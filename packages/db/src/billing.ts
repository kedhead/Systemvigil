import Stripe from "stripe";
import {
  orgBillingFromSubscription,
  priceLookupKey,
  type BillingInterval,
  type Org,
  type PaidPlanId,
} from "@systemvigil/core";
import { recordAudit } from "./audit";
import { appUrl } from "./email";
import { firestore } from "./admin";
import { refs } from "./refs";

let client: Stripe | null = null;

/** True once STRIPE_SECRET_KEY is set. Until then the Plan page shows billing as "coming soon". */
export function billingEnabled(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

export function stripe(): Stripe {
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("Online billing isn't set up yet.");
  client = new Stripe(key, { appInfo: { name: "System Vigil" } });
  return client;
}

async function ensureCustomer(orgId: string, email: string): Promise<string> {
  const org = (await refs.org(orgId).get()).data() as Org;
  if (org.stripeCustomerId) return org.stripeCustomerId;
  const customer = await stripe().customers.create({ email, name: org.name, metadata: { orgId } }, { idempotencyKey: `customer-${orgId}` });
  await refs.org(orgId).update({ stripeCustomerId: customer.id });
  return customer.id;
}

/** Hosted Stripe Checkout for a new subscription. Returns the URL to send the owner to. */
export async function createCheckout(orgId: string, owner: { email: string }, plan: PaidPlanId, interval: BillingInterval): Promise<string> {
  const org = (await refs.org(orgId).get()).data() as Org;
  if (org.stripeSubscriptionId) throw new Error("You already have a subscription. Use Manage billing to change it.");
  const key = priceLookupKey(plan, interval);
  const prices = await stripe().prices.list({ lookup_keys: [key], active: true, limit: 1 });
  const price = prices.data[0];
  if (!price) throw new Error(`Price ${key} is missing in Stripe. Run the Stripe setup script.`);
  const customer = await ensureCustomer(orgId, owner.email);
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: orgId,
    line_items: [{ price: price.id, quantity: 1 }],
    subscription_data: { metadata: { orgId } },
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    success_url: appUrl("/dashboard/plan?checkout=success"),
    cancel_url: appUrl("/dashboard/plan?checkout=cancelled"),
  });
  if (!session.url) throw new Error("Stripe didn't return a checkout link.");
  return session.url;
}

let portalConfig: string | undefined;
/** The portal settings made by `pnpm stripe:setup` (tagged sv=1). Falls back to the account default. */
async function portalConfiguration(): Promise<string | undefined> {
  if (portalConfig) return portalConfig;
  const list = await stripe().billingPortal.configurations.list({ active: true, limit: 100 });
  portalConfig = list.data.find((c) => c.metadata?.sv === "1")?.id;
  return portalConfig;
}

/** Stripe's billing portal: change plan, card, invoices, cancel. */
export async function createPortal(orgId: string): Promise<string> {
  const org = (await refs.org(orgId).get()).data() as Org;
  if (!org.stripeCustomerId) throw new Error("No billing account yet. Pick a plan first.");
  const s = await stripe().billingPortal.sessions.create({
    customer: org.stripeCustomerId,
    return_url: appUrl("/dashboard/plan"),
    configuration: await portalConfiguration(),
  });
  return s.url;
}

async function orgIdFor(sub: Stripe.Subscription): Promise<string | null> {
  if (sub.metadata?.orgId) return sub.metadata.orgId;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const snap = await firestore().collection("orgs").where("stripeCustomerId", "==", customer).limit(1).get();
  return snap.empty ? null : snap.docs[0]!.id;
}

/** Copy a subscription's state onto its org. Safe to run any number of times. */
export async function syncSubscription(sub: Stripe.Subscription, now = Date.now()): Promise<void> {
  const orgId = await orgIdFor(sub);
  if (!orgId) {
    console.warn("[billing] no org for subscription", sub.id);
    return;
  }
  const item = sub.items.data[0];
  const next = orgBillingFromSubscription({
    id: sub.id,
    status: sub.status,
    lookupKey: item?.price.lookup_key,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    currentPeriodEnd: item?.current_period_end ? item.current_period_end * 1000 : null,
  });
  const ref = refs.org(orgId);
  const before = (await ref.get()).data() as Org | undefined;
  // Don't let an old event for a replaced subscription undo the current one.
  if (before?.stripeSubscriptionId && before.stripeSubscriptionId !== sub.id && sub.status === "canceled") return;
  await ref.update(next);
  if (before?.plan !== next.plan || before?.subscriptionStatus !== next.subscriptionStatus) {
    await recordAudit(orgId, {
      actorUid: null, actorEmail: null, via: "system", at: now,
      action: "plan.changed", target: { type: "plan", name: next.plan },
      details: { from: before?.plan ?? null, to: next.plan, status: sub.status, interval: next.billingInterval },
    });
  }
}

const HANDLED = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
]);
export const STRIPE_WEBHOOK_EVENTS = [...HANDLED];

/** Verify and apply a Stripe webhook. Throws on a bad signature. */
export async function handleStripeWebhook(rawBody: string, signature: string | null): Promise<{ handled: boolean }> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signature) throw new Error("Webhook not configured");
  const event = stripe().webhooks.constructEvent(rawBody, signature, secret);
  if (!HANDLED.has(event.type)) return { handled: false };
  // Always read the latest subscription from Stripe, so out-of-order events can't leave stale state.
  let subId: string | null = null;
  if (event.type === "checkout.session.completed") {
    const s = event.data.object as Stripe.Checkout.Session;
    subId = typeof s.subscription === "string" ? s.subscription : s.subscription?.id ?? null;
  } else {
    subId = (event.data.object as Stripe.Subscription).id;
  }
  if (!subId) return { handled: false };
  const sub = await stripe().subscriptions.retrieve(subId);
  await syncSubscription(sub);
  return { handled: true };
}
