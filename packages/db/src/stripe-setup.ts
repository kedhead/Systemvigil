/**
 * One-time Stripe setup. Creates (or updates) everything System Vigil needs:
 * a product per paid plan, monthly + yearly prices with our lookup keys, the
 * billing portal settings, and the webhook endpoint.
 *
 *   STRIPE_SECRET_KEY=sk_test_... APP_URL=https://<your app> pnpm stripe:setup
 *
 * Safe to run again: it finds what's there by lookup key / URL and only adds
 * what's missing. Run it once with your test key and once with your live key.
 */
import Stripe from "stripe";
import { BILLING_INTERVALS, PAID_PLANS, PLANS, priceCents, priceLookupKey } from "@systemvigil/core";
import { STRIPE_WEBHOOK_EVENTS } from "./billing";

const key = process.env.STRIPE_SECRET_KEY;
const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
if (!key || !appUrl.startsWith("https://")) {
  console.error("Set STRIPE_SECRET_KEY and APP_URL (https://...) first.");
  process.exit(1);
}
const stripe = new Stripe(key);
/** Stripe Tax product code: "Software as a Service (SaaS) - Business Use". */
const TAX_CODE = "txcd_10103001";
const mode = key.startsWith("sk_live") ? "LIVE" : "test";

async function main() {
  console.log(`Setting up Stripe (${mode} mode) for ${appUrl}\n`);
  const portalProducts: Stripe.BillingPortal.ConfigurationCreateParams.Features.SubscriptionUpdate.Product[] = [];

  for (const plan of PAID_PLANS) {
    const def = PLANS[plan];
    const found = await stripe.products.search({ query: `metadata['sv_plan']:'${plan}'` });
    const product = found.data[0]
      ? await stripe.products.update(found.data[0].id, { tax_code: TAX_CODE })
      : await stripe.products.create({ name: `System Vigil ${def.name}`, description: def.blurb, tax_code: TAX_CODE, metadata: { sv_plan: plan } });
    const priceIds: string[] = [];
    for (const interval of BILLING_INTERVALS) {
      const lookup = priceLookupKey(plan, interval);
      const amount = priceCents(plan, interval);
      const existing = (await stripe.prices.list({ lookup_keys: [lookup], active: true, limit: 1 })).data[0];
      let price = existing;
      if (!existing || existing.unit_amount !== amount || existing.product !== product.id) {
        // Prices can't change amount, so make a new one and move the lookup key to it.
        price = await stripe.prices.create({
          product: product.id,
          currency: "usd",
          unit_amount: amount,
          recurring: { interval },
          lookup_key: lookup,
          transfer_lookup_key: true,
          tax_behavior: "exclusive",
          metadata: { sv_plan: plan },
        });
        if (existing) await stripe.prices.update(existing.id, { active: false });
        console.log(`  ${lookup}: $${amount / 100}/${interval} (new)`);
      } else {
        console.log(`  ${lookup}: $${amount / 100}/${interval} (ok)`);
      }
      priceIds.push(price!.id);
    }
    portalProducts.push({ product: product.id, prices: priceIds });
  }

  const portalSettings = {
    business_profile: { headline: "Manage your System Vigil plan" },
    default_return_url: `${appUrl}/dashboard/plan`,
    metadata: { sv: "1" },
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "address", "tax_id", "name"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end", proration_behavior: "none" },
      subscription_update: {
        enabled: true,
        default_allowed_updates: ["price"],
        proration_behavior: "create_prorations",
        products: portalProducts,
        // Upgrades apply now; downgrades and monthly-from-yearly wait for the renewal date.
        schedule_at_period_end: { conditions: [{ type: "decreasing_item_amount" }, { type: "shortening_interval" }] },
      },
    },
  } satisfies Stripe.BillingPortal.ConfigurationCreateParams;
  const configs = await stripe.billingPortal.configurations.list({ active: true, limit: 100 });
  const mine = configs.data.find((c) => c.metadata?.sv === "1");
  const portal = mine
    ? await stripe.billingPortal.configurations.update(mine.id, portalSettings)
    : await stripe.billingPortal.configurations.create(portalSettings);
  console.log(`\nBilling portal configured (${portal.id}).`);

  const url = `${appUrl}/api/stripe/webhook`;
  const events = STRIPE_WEBHOOK_EVENTS as Stripe.WebhookEndpointCreateParams.EnabledEvent[];
  const hooks = await stripe.webhookEndpoints.list({ limit: 100 });
  const hook = hooks.data.find((h) => h.url === url);
  if (hook) {
    await stripe.webhookEndpoints.update(hook.id, { enabled_events: events });
    console.log(`Webhook already exists: ${url}. Its signing secret is in the Stripe dashboard (Developers > Webhooks).`);
    if (hook.api_version && hook.api_version !== Stripe.API_VERSION) {
      console.log(`  Note: it uses API version ${hook.api_version}; this code is built for ${Stripe.API_VERSION}. Recreate it to match if events look wrong.`);
    }
  } else {
    // Pin the event shape to the API version this code was written against.
    const created = await stripe.webhookEndpoints.create({ url, enabled_events: events, api_version: Stripe.API_VERSION, description: "System Vigil plans" });
    console.log(`Webhook created: ${url}\n\n  STRIPE_WEBHOOK_SECRET=${created.secret}\n\nSave that as the stripe-webhook-secret App Hosting secret (README, Billing).`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
