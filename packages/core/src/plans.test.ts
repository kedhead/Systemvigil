import { describe, expect, it } from "vitest";
import {
  PLANS,
  PLAN_IDS,
  FEATURES,
  PlanLimitError,
  assertCheckInterval,
  assertFeature,
  assertWithinLimit,
  cheapestPlanWith,
  entitlementsFor,
  featuresAddedBy,
  hasFeature,
} from "./plans";
import { planAllowsPush } from "./push";

const NOW = 1_800_000_000_000;

describe("plans table", () => {
  it("each tier includes everything in the one below and never lowers a limit", () => {
    for (let i = 1; i < PLAN_IDS.length; i++) {
      const lo = PLANS[PLAN_IDS[i - 1]!];
      const hi = PLANS[PLAN_IDS[i]!];
      for (const f of lo.features) expect(hi.features).toContain(f);
      for (const k of Object.keys(lo.limits) as (keyof typeof lo.limits)[]) expect(hi.limits[k]).toBeGreaterThanOrEqual(lo.limits[k]);
      expect(hi.priceMonthly).toBeGreaterThan(lo.priceMonthly);
      expect(hi.minCheckIntervalSeconds).toBeLessThanOrEqual(lo.minCheckIntervalSeconds);
    }
  });

  it("Business covers every status.io Plus feature", () => {
    for (const f of FEATURES) expect(hasFeature(PLANS.business, f)).toBe(true);
  });

  it("puts Slack and Teams on Starter, white-label on Pro, SSO on Business", () => {
    expect(cheapestPlanWith("slack").id).toBe("starter");
    expect(cheapestPlanWith("msTeams").id).toBe("starter");
    expect(cheapestPlanWith("whiteLabel").id).toBe("pro");
    expect(cheapestPlanWith("sso").id).toBe("business");
  });

  it("lists only what a tier adds", () => {
    expect(featuresAddedBy("pro")).toContain("sms");
    expect(featuresAddedBy("pro")).not.toContain("slack");
  });
});

describe("entitlementsFor", () => {
  it("defaults to Free", () => {
    expect(entitlementsFor(undefined).id).toBe("free");
  });

  it("gives the trial plan until it ends, then the base plan", () => {
    const org = { plan: "free" as const, trialPlan: "pro" as const, trialEndsAt: NOW + 1000 };
    const during = entitlementsFor(org, NOW);
    expect(during.id).toBe("pro");
    expect(during.trialing).toBe(true);
    expect(during.basePlan).toBe("free");
    const after = entitlementsFor(org, NOW + 1000);
    expect(after.id).toBe("free");
    expect(after.trialing).toBe(false);
    expect(after.trialEndsAt).toBeNull();
  });

  it("treats pre-plan (poc) orgs as unlimited", () => {
    const e = entitlementsFor({ plan: "poc" }, NOW);
    expect(e.limits.subscribers).toBe(Number.POSITIVE_INFINITY);
    expect(hasFeature(e, "sso")).toBe(true);
    expect(() => assertWithinLimit(e, "monitors", 10_000)).not.toThrow();
  });
});

describe("limit checks", () => {
  const free = entitlementsFor({ plan: "free" }, NOW);

  it("allows up to the cap and blocks past it with an upgrade hint", () => {
    expect(() => assertWithinLimit(free, "monitors", 2)).not.toThrow();
    expect(() => assertWithinLimit(free, "monitors", 3)).toThrow(PlanLimitError);
    expect(() => assertWithinLimit(free, "monitors", 3)).toThrow(/Upgrade to Starter for 10/);
  });

  it("checks bulk adds", () => {
    expect(() => assertWithinLimit(free, "subscribers", 90, 10)).not.toThrow();
    expect(() => assertWithinLimit(free, "subscribers", 90, 11)).toThrow(/100 subscribers/);
  });

  it("says when a plan has none of something", () => {
    expect(() => assertWithinLimit(free, "metrics", 0)).toThrow(/doesn't include metrics/);
  });

  it("gates features and check speed", () => {
    expect(() => assertFeature(free, "slack", "Slack")).toThrow(/Starter plan/);
    expect(() => assertCheckInterval(free, 60)).toThrow(/every 5 minutes/);
    expect(() => assertCheckInterval(free, 300)).not.toThrow();
    const biz = entitlementsFor({ plan: "business" }, NOW);
    expect(() => assertCheckInterval(biz, 30)).not.toThrow();
  });

  it("keeps push on for every plan", () => {
    for (const plan of PLAN_IDS) expect(planAllowsPush({ plan }, NOW)).toBe(true);
  });
});
