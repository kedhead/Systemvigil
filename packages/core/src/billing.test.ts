import { describe, expect, it } from "vitest";
import { checkoutIdempotencyKey, decideSync, orgBillingFromSubscription, parseLookupKey, priceCents, priceLookupKey } from "./billing";

const sub = (status: string, lookupKey = "sv_pro_monthly") => ({ id: "sub_1", status, lookupKey, cancelAtPeriodEnd: false, currentPeriodEnd: 1 });

describe("billing", () => {
  it("round-trips lookup keys and prices", () => {
    expect(priceLookupKey("business", "year")).toBe("sv_business_yearly");
    expect(parseLookupKey("sv_starter_monthly")).toEqual({ plan: "starter", interval: "month" });
    expect(parseLookupKey("sv_free_monthly")).toBeNull();
    expect(priceCents("pro", "month")).toBe(7900);
    expect(priceCents("pro", "year")).toBe(79000);
  });

  it("turns the plan on for active, trialing and past_due, and ends the free trial", () => {
    for (const s of ["active", "trialing", "past_due"]) {
      const b = orgBillingFromSubscription(sub(s));
      expect(b.plan).toBe("pro");
      expect(b.trialEndsAt).toBeNull();
    }
  });

  it("drops to Free when the subscription ends or never got paid", () => {
    for (const s of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"]) {
      const b = orgBillingFromSubscription(sub(s));
      expect(b.plan).toBe("free");
      expect("trialEndsAt" in b).toBe(false);
    }
    expect(orgBillingFromSubscription(sub("canceled")).stripeSubscriptionId).toBeNull();
  });

  it("ignores prices that aren't ours", () => {
    expect(orgBillingFromSubscription(sub("active", "something_else")).plan).toBe("free");
  });

  it("treats incomplete_expired as ended, like canceled", () => {
    const b = orgBillingFromSubscription(sub("incomplete_expired"));
    expect(b.stripeSubscriptionId).toBeNull();
    expect(b.endedSubscriptionId).toBe("sub_1");
  });

  it("reuses one checkout key for repeat clicks, and a new one later", () => {
    const t = 1_700_000_000_000;
    expect(checkoutIdempotencyKey("o", "sv_pro_monthly", t)).toBe(checkoutIdempotencyKey("o", "sv_pro_monthly", t + 1000));
    expect(checkoutIdempotencyKey("o", "sv_pro_monthly", t)).not.toBe(checkoutIdempotencyKey("o", "sv_pro_yearly", t));
    expect(checkoutIdempotencyKey("o", "sv_pro_monthly", t)).not.toBe(checkoutIdempotencyKey("o", "sv_pro_monthly", t + 3_600_000));
  });

  describe("decideSync", () => {
    const s = (id: string, status: string, customer = "cus_1") => ({ id, status, customer });
    it("applies a first or repeated event for the org's subscription", () => {
      expect(decideSync({}, s("sub_1", "active"))).toEqual({ apply: true, duplicate: false });
      expect(decideSync({ stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" }, s("sub_1", "active"))).toEqual({ apply: true, duplicate: false });
    });
    it("rejects a subscription that belongs to another customer", () => {
      expect(decideSync({ stripeCustomerId: "cus_2" }, s("sub_1", "active"))).toEqual({ apply: false, reason: "customer-mismatch" });
    });
    it("won't let an old cancelled subscription undo its replacement", () => {
      expect(decideSync({ stripeSubscriptionId: "sub_2" }, s("sub_1", "canceled"))).toEqual({ apply: false, reason: "replaced" });
    });
    it("won't revive a subscription that already ended", () => {
      expect(decideSync({ endedSubscriptionId: "sub_1" }, s("sub_1", "active"))).toEqual({ apply: false, reason: "already-ended" });
      expect(decideSync({ endedSubscriptionId: "sub_1" }, s("sub_2", "active"))).toEqual({ apply: true, duplicate: false });
    });
    it("flags a second live subscription", () => {
      expect(decideSync({ stripeSubscriptionId: "sub_1" }, s("sub_2", "active"))).toEqual({ apply: true, duplicate: true });
    });
  });
});
