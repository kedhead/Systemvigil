import { describe, expect, it } from "vitest";
import { activeUnderCap, effectiveIntervalSeconds, entitlementsFor, planGaps, type PlanState } from "./index";

const free = entitlementsFor({ plan: "free" });
const biz = entitlementsFor({ plan: "business" });
const base: PlanState = {
  usage: { pages: 1, subscribers: 10, members: 1, metrics: 0, monitors: 1 },
  fastMonitors: 0, customDomains: 0, privatePages: 0, whiteLabelPages: 0, customCssPages: 0, customCodePages: 0,
  customEmailDomains: 0, ssoEnabled: false, smsSubscribers: 0, integrations: {}, externalSources: 0, locationMapPages: 0,
};

describe("downgrade", () => {
  it("clamps check intervals to the plan", () => {
    expect(effectiveIntervalSeconds(free, 30)).toBe(300);
    expect(effectiveIntervalSeconds(free, 600)).toBe(600);
    expect(effectiveIntervalSeconds(biz, 30)).toBe(30);
  });

  it("keeps the oldest items under a cap", () => {
    const items = [{ id: "c", createdAt: 3 }, { id: "a", createdAt: 1 }, { id: "b", createdAt: 2 }];
    expect([...activeUnderCap(items, 2)].sort()).toEqual(["a", "b"]);
    expect(activeUnderCap(items, 0).size).toBe(0);
    expect(activeUnderCap(items, Number.POSITIVE_INFINITY).size).toBe(3);
  });

  it("lists nothing when the plan covers everything", () => {
    expect(planGaps(biz, { ...base, customDomains: 1, ssoEnabled: true, integrations: { slack: 2 } })).toEqual([]);
  });

  it("lists what a Free org lost", () => {
    const gaps = planGaps(free, {
      ...base,
      usage: { ...base.usage, monitors: 8, metrics: 2 },
      fastMonitors: 3, customDomains: 1, ssoEnabled: true, smsSubscribers: 4, integrations: { slack: 1, webhookNotifications: 2 },
    });
    const keys = gaps.map((g) => g.key);
    expect(keys).toEqual(expect.arrayContaining(["monitors", "metrics", "checkInterval", "customDomain", "sso", "sms", "slack"]));
    // Webhooks are on Free.
    expect(keys).not.toContain("webhookNotifications");
    expect(gaps.find((g) => g.key === "monitors")!.text).toContain("You have 8 uptime checks; Free includes 3.");
    expect(gaps.find((g) => g.key === "customDomain")!.text).toContain("is on Starter");
  });
});
