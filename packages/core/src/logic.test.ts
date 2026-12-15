import { describe, expect, it } from "vitest";
import {
  addMinutes,
  aggregateUptime,
  componentsMatch,
  dayLevel,
  emptyDay,
  evaluateCheck,
  inQuietHours,
  isExpectedResponse,
  lastNDays,
  overallStatus,
  ruleMatches,
  trimRecent,
  uptimePercent,
} from "./logic";
import type { AlertRule } from "./types";

describe("overallStatus", () => {
  it("picks the worst status", () => {
    expect(overallStatus([])).toBe("operational");
    expect(overallStatus(["operational", "maintenance"])).toBe("maintenance");
    expect(overallStatus(["degraded", "major_outage", "partial_outage"])).toBe("major_outage");
  });
});

describe("uptime", () => {
  it("counts major fully and partial at 30%", () => {
    let d = emptyDay("2026-12-14");
    d = addMinutes(d, "operational", 1000);
    d = addMinutes(d, "major_outage", 100);
    d = addMinutes(d, "partial_outage", 100);
    d = addMinutes(d, "maintenance", 240);
    expect(d.totalMinutes).toBe(1440);
    expect(uptimePercent(d)).toBeCloseTo(((1440 - 130) / 1440) * 100);
    expect(dayLevel(d)).toBe("major");
  });
  it("returns null with no data", () => {
    expect(uptimePercent(emptyDay("x"))).toBeNull();
    expect(aggregateUptime([null, undefined])).toBeNull();
    expect(dayLevel(undefined)).toBe("none");
  });
  it("aggregates across days", () => {
    const a = addMinutes(emptyDay("a"), "operational", 100);
    const b = addMinutes(emptyDay("b"), "major_outage", 100);
    expect(aggregateUptime([a, b])).toBe(50);
  });
  it("lists and trims days", () => {
    const now = Date.UTC(2026, 11, 14, 12);
    const days = lastNDays(3, now);
    expect(days).toEqual(["2026-12-12", "2026-12-13", "2026-12-14"]);
    const trimmed = trimRecent({ "2026-01-01": emptyDay("2026-01-01"), "2026-12-14": emptyDay("2026-12-14") }, 90, now);
    expect(Object.keys(trimmed)).toEqual(["2026-12-14"]);
  });
});

describe("evaluateCheck", () => {
  const base = { state: "up" as const, consecutiveFailures: 0, consecutiveSuccesses: 5, failureThreshold: 2, recoveryThreshold: 2 };
  it("goes down only after the failure threshold", () => {
    const first = evaluateCheck(base, { ok: false });
    expect(first.changed).toBeNull();
    expect(first.next.state).toBe("up");
    const second = evaluateCheck({ ...base, ...first.next }, { ok: false });
    expect(second.changed).toBe("down");
    expect(second.next.state).toBe("down");
    const third = evaluateCheck({ ...base, ...second.next }, { ok: false });
    expect(third.changed).toBeNull();
  });
  it("recovers after the recovery threshold", () => {
    const down = { ...base, state: "down" as const, consecutiveFailures: 3, consecutiveSuccesses: 0 };
    const a = evaluateCheck(down, { ok: true });
    expect(a.next.state).toBe("down");
    expect(a.changed).toBeNull();
    const b = evaluateCheck({ ...down, ...a.next }, { ok: true });
    expect(b.next.state).toBe("up");
    expect(b.changed).toBe("up");
  });
  it("moves unknown to up on first success", () => {
    const r = evaluateCheck({ ...base, state: "unknown", consecutiveSuccesses: 0 }, { ok: true });
    expect(r.next.state).toBe("up");
    expect(r.changed).toBeNull();
  });
});

describe("isExpectedResponse", () => {
  const m = { expectedStatusMin: 200, expectedStatusMax: 299, keyword: null };
  it("checks status range and keyword", () => {
    expect(isExpectedResponse(m, 200, "").ok).toBe(true);
    expect(isExpectedResponse(m, 503, "").ok).toBe(false);
    expect(isExpectedResponse({ ...m, keyword: "ok" }, 200, "all ok").ok).toBe(true);
    expect(isExpectedResponse({ ...m, keyword: "ok" }, 200, "nope").error).toMatch(/Keyword/);
  });
});

describe("alert rules", () => {
  const rule: AlertRule = {
    id: "r",
    uid: "u",
    orgId: "o",
    name: "Ops",
    componentIds: ["api"],
    impacts: ["major", "critical"],
    events: ["incident.created", "incident.resolved"],
    channels: ["email"],
    quietHours: { enabled: true, startHour: 22, endHour: 7, tz: "UTC" },
    criticalBypassesQuietHours: true,
    enabled: true,
    createdAt: 0,
  };
  const noon = Date.UTC(2026, 11, 14, 12);
  const night = Date.UTC(2026, 11, 14, 23);
  const ev = { kind: "incident.created" as const, impact: "major" as const, componentIds: ["api"] };

  it("matches components, impacts, events and channels", () => {
    expect(ruleMatches(rule, ev, "email", noon)).toBe(true);
    expect(ruleMatches(rule, ev, "push", noon)).toBe(false);
    expect(ruleMatches(rule, { ...ev, impact: "minor" }, "email", noon)).toBe(false);
    expect(ruleMatches(rule, { ...ev, componentIds: ["web"] }, "email", noon)).toBe(false);
    expect(ruleMatches(rule, { ...ev, kind: "incident.updated" }, "email", noon)).toBe(false);
    expect(ruleMatches({ ...rule, enabled: false }, ev, "email", noon)).toBe(false);
  });
  it("respects quiet hours with critical bypass", () => {
    expect(inQuietHours(rule.quietHours, night)).toBe(true);
    expect(inQuietHours(rule.quietHours, noon)).toBe(false);
    expect(ruleMatches(rule, ev, "email", night)).toBe(false);
    expect(ruleMatches(rule, { ...ev, impact: "critical" }, "email", night)).toBe(true);
  });
  it("handles quiet hours in other time zones", () => {
    // 12:00 UTC is 04:00 in Los Angeles (PST), inside 22 -> 7.
    expect(inQuietHours({ ...rule.quietHours, tz: "America/Los_Angeles" }, noon)).toBe(true);
  });
  it("treats empty component lists as all", () => {
    expect(componentsMatch([], ["x"])).toBe(true);
    expect(componentsMatch(["x"], [])).toBe(true);
  });
});
