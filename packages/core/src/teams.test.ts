import { describe, expect, it } from "vitest";
import { planRecipients, scopeMatches, teamComponentIds, teamMatches, type AlertEvent } from "./logic";
import { parseEmailList, type AlertRule, type Subscriber, type Team } from "./types";

const noon = Date.UTC(2026, 11, 15, 12);
const groupOf = new Map<string, string | null>([["api", "core"], ["web", "core"], ["payroll", "finance"], ["docs", null]]);

const team = (over: Partial<Team> = {}): Team => ({
  id: "t1", name: "Sysadmins", memberUids: [], emails: [], componentIds: [], groupIds: [],
  impacts: ["minor", "major", "critical"], events: ["incident.created", "incident.updated", "incident.resolved", "maintenance.scheduled"],
  quietHours: { enabled: false, startHour: 22, endHour: 7, tz: "UTC" }, criticalBypassesQuietHours: true, enabled: true, createdAt: 0, updatedAt: 0, ...over,
});
const sub = (over: Partial<Subscriber> = {}): Subscriber => ({
  id: "s1", channel: "email", target: "cust@example.com", componentIds: [], confirmed: true, token: "tok", createdAt: 0, ...over,
});
const rule = (over: Partial<AlertRule> = {}): AlertRule => ({
  id: "r1", uid: "u1", orgId: "o", name: "Mine", componentIds: [], impacts: ["major", "critical"], events: ["incident.created"], channels: ["email"],
  quietHours: { enabled: false, startHour: 22, endHour: 7, tz: "UTC" }, criticalBypassesQuietHours: true, enabled: true, createdAt: 0, ...over,
});
const ev: AlertEvent = { kind: "incident.created", impact: "major", componentIds: ["payroll"] };
const members = new Map([["u1", { email: "Owner@Acme.com" }], ["u2", { email: "fin@acme.com", mutedTeamIds: ["fin"] }]]);

describe("scopeMatches", () => {
  it("matches components, whole groups, and everything when empty", () => {
    expect(scopeMatches({ componentIds: [] }, ["api"], groupOf)).toBe(true);
    expect(scopeMatches({ componentIds: ["api"] }, ["web"], groupOf)).toBe(false);
    expect(scopeMatches({ componentIds: [], groupIds: ["core"] }, ["web"], groupOf)).toBe(true);
    expect(scopeMatches({ componentIds: [], groupIds: ["core"] }, ["docs"], groupOf)).toBe(false);
    expect(scopeMatches({ componentIds: ["api"] }, [], groupOf)).toBe(true);
  });
  it("expands a team's groups into components", () => {
    expect(teamComponentIds(team(), groupOf)).toBeNull();
    expect([...teamComponentIds(team({ componentIds: ["docs"], groupIds: ["core"] }), groupOf)!].sort()).toEqual(["api", "docs", "web"]);
  });
});

describe("teamMatches", () => {
  const finance = team({ id: "fin", name: "Finance", groupIds: ["finance"], impacts: ["major", "critical"] });
  it("filters by scope, impact and event", () => {
    expect(teamMatches(finance, ev, groupOf, noon)).toBe(true);
    expect(teamMatches(finance, { ...ev, componentIds: ["api"] }, groupOf, noon)).toBe(false);
    expect(teamMatches(finance, { ...ev, impact: "minor" }, groupOf, noon)).toBe(false);
    expect(teamMatches(finance, { ...ev, kind: "maintenance.started", impact: "none" }, groupOf, noon)).toBe(false);
    expect(teamMatches({ ...finance, enabled: false }, ev, groupOf, noon)).toBe(false);
  });
  it("explicit picks skip filters but keep quiet hours", () => {
    expect(teamMatches(finance, { ...ev, componentIds: ["api"], impact: "minor" }, groupOf, noon, true)).toBe(true);
    const quiet = { ...finance, quietHours: { enabled: true, startHour: 0, endHour: 23, tz: "UTC" } };
    expect(teamMatches(quiet, ev, groupOf, noon, true)).toBe(false);
    expect(teamMatches(quiet, { ...ev, impact: "critical" }, groupOf, noon, true)).toBe(true);
  });
});

describe("planRecipients", () => {
  const finance = team({ id: "fin", name: "Finance", groupIds: ["finance"], memberUids: ["u1", "u2"], emails: ["finance@acme.com", "owner@acme.com"] });
  const sysadmins = team({ id: "sys", name: "Sysadmins", componentIds: ["api"], emails: ["ops@acme.com"] });
  const base = {
    event: ev, audience: { subscribers: true, teams: "auto" as const }, members, groupOf, now: noon,
    teams: [finance, sysadmins], rules: [rule()],
    subscribers: [sub(), sub({ id: "s2", target: "finance@acme.com" }), sub({ id: "s3", target: "api-only@x.com", componentIds: ["api"] }), sub({ id: "s4", target: "pending@x.com", confirmed: false })],
  };

  it("sends one email per address with personal > team > subscriber precedence", () => {
    const plan = planRecipients(base);
    const by = Object.fromEntries(plan.emails.map((r) => [r.email, r.kind]));
    expect(by).toEqual({ "owner@acme.com": "personal", "finance@acme.com": "team", "cust@example.com": "subscriber" });
    expect(plan.teamNames).toEqual(["Finance"]);
  });

  it("respects a member's mute", () => {
    const plan = planRecipients(base);
    expect(plan.emails.some((r) => r.email === "fin@acme.com")).toBe(false);
  });

  it("internal events and subscribers:false skip subscribers", () => {
    expect(planRecipients({ ...base, internal: true }).emails.some((r) => r.kind === "subscriber")).toBe(false);
    expect(planRecipients({ ...base, audience: { subscribers: false, teams: "auto" } }).emails.some((r) => r.kind === "subscriber")).toBe(false);
  });

  it("picked teams replace auto matching", () => {
    const plan = planRecipients({ ...base, rules: [], audience: { subscribers: false, teams: ["sys"] } });
    expect(plan.teamNames).toEqual(["Sysadmins"]);
    expect(plan.emails.map((r) => r.email)).toEqual(["ops@acme.com"]);
    expect(planRecipients({ ...base, rules: [], audience: { subscribers: false, teams: [] } }).emails).toEqual([]);
  });
});

describe("parseEmailList", () => {
  it("pulls addresses out of CSV and pasted text", () => {
    const { emails, invalid } = parseEmailList('email,name\n"A@x.com",Ann Lee\nb@y.org; a@x.com\nbad@\n<c@z.io>');
    expect(emails).toEqual(["a@x.com", "b@y.org", "c@z.io"]);
    expect(invalid).toEqual(["bad@"]);
  });
});

describe("planRecipients push", () => {
  const ops = team({ id: "ops", name: "Ops", memberUids: ["u1", "u2", "u3"] });
  const m = new Map([
    ["u1", { email: "a@x.com" }],
    ["u2", { email: "b@x.com", teamPush: false }],
    ["u3", { email: "c@x.com", mutedTeamIds: ["ops"] }],
    ["u4", { email: "d@x.com" }],
  ]);
  const base = { event: ev, audience: { subscribers: false, teams: "auto" as const }, members: m, groupOf, now: noon, subscribers: [], teams: [ops] };

  it("pushes team members unless they turned team push off or muted the team", () => {
    const plan = planRecipients({ ...base, rules: [] });
    expect(plan.push).toEqual([{ uid: "u1", via: "team", teamId: "ops", teamName: "Ops" }]);
  });
  it("personal push rules win and still apply with team push off", () => {
    const plan = planRecipients({ ...base, rules: [rule({ uid: "u1", channels: ["push"] }), rule({ id: "r2", uid: "u2", name: "Mine too", channels: ["push"] })] });
    expect(plan.push.map((p) => [p.uid, p.via])).toEqual([["u1", "personal"], ["u2", "personal"]]);
  });
  it("email-only teams send no push", () => {
    expect(planRecipients({ ...base, rules: [], teams: [{ ...ops, push: false }] }).push).toEqual([]);
  });
});
