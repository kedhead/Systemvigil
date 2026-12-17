import Stripe from "stripe";
import { Timestamp } from "firebase-admin/firestore";
import {
  BLOCKS_NEW_CHECKOUT,
  checkoutIdempotencyKey,
  decideSync,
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
  // One subscription per org: if Stripe already has a live one (say the webhook
  // hasn't landed yet, or it was made in the dashboard), send them to the portal.
  const existing = await stripe().subscriptions.list({ customer, status: "all", limit: 20 });
  if (existing.data.some((s) => BLOCKS_NEW_CHECKOUT.has(s.status))) {
    throw new Error("You already have a subscription. Use Manage billing to change it.");
  }
  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: orgId,
    line_items: [{ price: price.id, quantity: 1 }],
    subscription_data: { metadata: { orgId }, billing_mode: { type: "flexible" } },
    // Off until Stripe Tax registrations exist (README, Billing → Tax).
    ...(process.env.STRIPE_AUTOMATIC_TAX === "1" ? { automatic_tax: { enabled: true } } : {}),
    allow_promotion_codes: true,
    billing_address_collection: "auto",
    tax_id_collection: { enabled: true },
    customer_update: { name: "auto", address: "auto" },
    success_url: appUrl("/dashboard/plan?checkout=success"),
    cancel_url: appUrl("/dashboard/plan?checkout=cancelled"),
  }, { idempotencyKey: checkoutIdempotencyKey(orgId, key) });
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

/**
 * Copy a subscription's state onto its org. Safe to run any number of times:
 * pass the event id and a repeat delivery is skipped in the same transaction
 * that applies the first one.
 */
export async function syncSubscription(sub: Stripe.Subscription, opts: { eventId?: string; eventType?: string; now?: number } = {}): Promise<void> {
  const now = opts.now ?? Date.now();
  const orgId = await orgIdFor(sub);
  if (!orgId) {
    console.warn("[billing] no org for subscription", sub.id);
    return;
  }
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const item = sub.items.data[0];
  const next = orgBillingFromSubscription({
    id: sub.id,
    status: sub.status,
    lookupKey: item?.price.lookup_key,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    currentPeriodEnd: item?.current_period_end ? item.current_period_end * 1000 : null,
  });
  const ref = refs.org(orgId);
  const eventRef = opts.eventId ? firestore().doc(`stripeEvents/${opts.eventId}`) : null;

  const before = await firestore().runTransaction(async (tx) => {
    const [orgSnap, eventSnap] = await Promise.all([tx.get(ref), eventRef ? tx.get(eventRef) : Promise.resolve(null)]);
    if (eventSnap?.exists) return null;
    const org = orgSnap.data() as Org | undefined;
    if (!org) throw new Error(`Org ${orgId} not found`); // 500, so Stripe retries
    const decision = decideSync(org, { id: sub.id, customer, status: sub.status });
    if (eventRef) {
      tx.set(eventRef, { type: opts.eventType ?? null, orgId, subscriptionId: sub.id, applied: decision.apply, at: now, expiresAt: Timestamp.fromMillis(now + 30 * 86_400_000) });
    }
    if (!decision.apply) {
      console.warn("[billing] skipped subscription", sub.id, "for org", orgId, decision.reason);
      return null;
    }
    if (decision.duplicate) {
      console.error("[billing] org", orgId, "has a second live subscription", sub.id, "besides", org.stripeSubscriptionId, "- cancel one in the Stripe dashboard");
    }
    // Attach the customer if the subscription was made in the dashboard (PO / invoice billing).
    tx.update(ref, { ...next, ...(org.stripeCustomerId ? {} : { stripeCustomerId: customer }) });
    return org;
  });
  if (!before) return;
  if (before.plan !== next.plan || before.subscriptionStatus !== next.subscriptionStatus) {
    await recordAudit(orgId, {
      actorUid: null, actorEmail: null, via: "system", at: now,
      action: "plan.changed", target: { type: "plan", name: next.plan },
      details: { from: before.plan ?? null, to: next.plan, status: sub.status, interval: next.billingInterval },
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
  // Renewals and failed payments: the subscription's status (active / past_due) is re-read from Stripe.
  "invoice.paid",
  "invoice.payment_failed",
]);
export const STRIPE_WEBHOOK_EVENTS = [...HANDLED];

function idOf(v: string | { id: string } | null | undefined): string | null {
  return typeof v === "string" ? v : v?.id ?? null;
}

/** Verify and apply a Stripe webhook. Throws on a bad signature. */
export async function handleStripeWebhook(rawBody: string, signature: string | null): Promise<{ handled: boolean }> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !signature) throw new Error("Webhook not configured");
  const event = stripe().webhooks.constructEvent(rawBody, signature, secret);
  if (!HANDLED.has(event.type)) return { handled: false };
  // Always read the latest subscription from Stripe, so out-of-order events can't leave stale state.
  let subId: string | null = null;
  if (event.type === "checkout.session.completed") {
    subId = idOf((event.data.object as Stripe.Checkout.Session).subscription);
  } else if (event.type.startsWith("invoice.")) {
    subId = idOf((event.data.object as Stripe.Invoice).parent?.subscription_details?.subscription);
  } else {
    subId = (event.data.object as Stripe.Subscription).id;
  }
  if (!subId) return { handled: false };
  const sub = await stripe().subscriptions.retrieve(subId);
  await syncSubscription(sub, { eventId: event.id, eventType: event.type });
  return { handled: true };
}
