import { describe, expect, it } from "vitest";
import { orgBillingFromSubscription, parseLookupKey, priceCents, priceLookupKey } from "./billing";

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
});
