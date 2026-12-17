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

/** What to store on the org for a subscription. */
export function orgBillingFromSubscription(sub: SubscriptionSnapshot) {
  const parsed = parseLookupKey(sub.lookupKey);
  const paid = parsed && KEEPS_PLAN.has(sub.status);
  return {
    plan: paid ? parsed.plan : ("free" as PlanId),
    billingInterval: parsed?.interval ?? null,
    stripeSubscriptionId: sub.status === "canceled" ? null : sub.id,
    subscriptionStatus: sub.status,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    currentPeriodEnd: sub.currentPeriodEnd,
    /** A paid plan ends any free trial. */
    ...(paid ? { trialPlan: null, trialEndsAt: null } : {}),
  };
}
