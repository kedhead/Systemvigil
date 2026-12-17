import { PLANS, PLAN_IDS, type PlanId } from "./plans";

export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];
export type PaidPlanId = Exclude<PlanId, "free">;
export const PAID_PLANS = PLAN_IDS.filter((p): p is PaidPlanId => p !== "free");

/** Two months free when paying yearly. */
export const YEARLY_MONTHS = 10;

/** Stripe price lookup keys, so code never hard-codes price ids. */
export function priceLookupKey(plan: PaidPlanId, interval: BillingInterval): string {
  return `sv_${plan}_${interval === "month" ? "monthly" : "yearly"}`;
}

export function parseLookupKey(key: string | null | undefined): { plan: PaidPlanId; interval: BillingInterval } | null {
  const m = /^sv_(starter|pro|business)_(monthly|yearly)$/.exec(key ?? "");
  return m ? { plan: m[1] as PaidPlanId, interval: m[2] === "monthly" ? "month" : "year" } : null;
}

export function priceCents(plan: PaidPlanId, interval: BillingInterval): number {
  return PLANS[plan].priceMonthly * 100 * (interval === "month" ? 1 : YEARLY_MONTHS);
}

/** Stripe subscription statuses that keep the paid plan on. past_due = grace while Stripe retries the card. */
const KEEPS_PLAN = new Set(["active", "trialing", "past_due"]);

export interface SubscriptionSnapshot {
  id: string;
  status: string;
  lookupKey: string | null | undefined;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: number | null;
}

/** Stripe's terminal subscription statuses: once there, a subscription never comes back. */
export const ENDED_STATUSES: ReadonlySet<string> = new Set(["canceled", "incomplete_expired"]);

/**
 * Statuses that count as "already subscribed" when someone starts Checkout
 * (Stripe's "limit customers to one subscription" guidance), so an org can't
 * end up paying for two plans at once.
 */
export const BLOCKS_NEW_CHECKOUT: ReadonlySet<string> = new Set(["active", "trialing", "past_due", "unpaid", "paused"]);

/**
 * Idempotency key for a Checkout Session. A double click or a retried request
 * inside the same 10 minutes gets the same session back instead of a second one.
 */
export function checkoutIdempotencyKey(orgId: string, lookupKey: string, now = Date.now()): string {
  return `checkout-${orgId}-${lookupKey}-${Math.floor(now / 600_000)}`;
}

/** What the org already knows about its Stripe billing. */
export interface OrgBillingState {
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  endedSubscriptionId?: string | null;
}

export type SyncDecision =
  | { apply: true; duplicate: boolean }
  | { apply: false; reason: "customer-mismatch" | "replaced" | "already-ended" };

/**
 * Whether a freshly retrieved subscription may be written onto the org.
 * Guards against a subscription from another customer, an old subscription
 * undoing the one that replaced it, and a late event reviving an ended one.
 */
export function decideSync(org: OrgBillingState, sub: { id: string; customer: string; status: string }): SyncDecision {
  if (org.stripeCustomerId && org.stripeCustomerId !== sub.customer) return { apply: false, reason: "customer-mismatch" };
  if (org.endedSubscriptionId === sub.id && !ENDED_STATUSES.has(sub.status)) return { apply: false, reason: "already-ended" };
  const other = !!org.stripeSubscriptionId && org.stripeSubscriptionId !== sub.id;
  if (other && ENDED_STATUSES.has(sub.status)) return { apply: false, reason: "replaced" };
  return { apply: true, duplicate: other };
}

/** What to store on the org for a subscription. */
export function orgBillingFromSubscription(sub: SubscriptionSnapshot) {
  const parsed = parseLookupKey(sub.lookupKey);
  const paid = parsed && KEEPS_PLAN.has(sub.status);
  const ended = ENDED_STATUSES.has(sub.status);
  return {
    plan: paid ? parsed.plan : ("free" as PlanId),
    billingInterval: parsed?.interval ?? null,
    stripeSubscriptionId: ended ? null : sub.id,
    ...(ended ? { endedSubscriptionId: sub.id } : {}),
    subscriptionStatus: sub.status,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    currentPeriodEnd: sub.currentPeriodEnd,
    /** A paid plan ends any free trial. */
    ...(paid ? { trialPlan: null, trialEndsAt: null } : {}),
  };
}
