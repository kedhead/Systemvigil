import { describe, expect, it } from "vitest";
import { integrationInputSchema, integrationMatches, integrationUrlProblem, slackMessage, teamsMessage, webhookPayload, type OutboundEvent } from "./integrations";

const base = { enabled: true, audience: "public" as const, events: ["incident.created", "incident.resolved"] as const, impacts: ["major", "critical"] as const, componentIds: [], groupIds: [] };
const groupOf = new Map<string, string | null>([["api", "core"], ["web", null]]);
const ev = (o: Partial<Parameters<typeof integrationMatches>[1]> = {}) => ({ kind: "incident.created" as const, impact: "major" as const, componentIds: ["api"], internal: false, toSubscribers: true, ...o });

describe("integration matching", () => {
  it("filters by event, impact and scope", () => {
    const i = { ...base, events: [...base.events], impacts: [...base.impacts] };
    expect(integrationMatches(i, ev(), groupOf)).toBe(true);
    expect(integrationMatches(i, ev({ kind: "incident.updated" }), groupOf)).toBe(false);
    expect(integrationMatches(i, ev({ impact: "minor" }), groupOf)).toBe(false);
    expect(integrationMatches({ ...i, groupIds: ["core"] }, ev(), groupOf)).toBe(true);
    expect(integrationMatches({ ...i, componentIds: ["web"] }, ev(), groupOf)).toBe(false);
    expect(integrationMatches({ ...i, enabled: false }, ev(), groupOf)).toBe(false);
  });

  it("keeps internal updates out of public integrations", () => {
    const i = { ...base, events: [...base.events], impacts: [...base.impacts] };
    expect(integrationMatches(i, ev({ internal: true }), groupOf)).toBe(false);
    expect(integrationMatches(i, ev({ toSubscribers: false }), groupOf)).toBe(false);
    expect(integrationMatches({ ...i, audience: "internal" }, ev({ internal: true, toSubscribers: false }), groupOf)).toBe(true);
  });
});

describe("integration URLs", () => {
  it("requires https and the right host for Slack and Teams", () => {
    expect(integrationUrlProblem("webhook", "http://x.test/h")).toMatch(/https/);
    expect(integrationUrlProblem("webhook", "https://u:p@x.test/h")).toMatch(/password/);
    expect(integrationUrlProblem("webhook", "https://x.test/h")).toBeNull();
    expect(integrationUrlProblem("slack", "https://evil.test/services/x")).toMatch(/hooks.slack.com/);
    expect(integrationUrlProblem("slack", "https://hooks.slack.com/services/T/B/X")).toBeNull();
    expect(integrationUrlProblem("msteams", "https://prod-12.westus.logic.azure.com:443/workflows/abc")).toBeNull();
    expect(integrationUrlProblem("msteams", "https://example.com/x")).toMatch(/Workflows/);
  });

  it("validates input", () => {
    const r = integrationInputSchema.safeParse({ type: "slack", name: "Ops", url: "https://example.com", audience: "internal", componentIds: [], groupIds: [], events: ["incident.created"], impacts: ["major"] });
    expect(r.success).toBe(false);
  });
});

const e: OutboundEvent = {
  kind: "maintenance.scheduled", id: "m1", title: "DB <upgrade>", status: "Scheduled", impact: "none", message: "Read-only for 5 min & then back",
  internal: false, url: "https://x.test/s/a/maintenance/m1", page: { name: "Acme", url: "https://x.test/s/a", brandColor: "#4f46e5" },
  components: [{ id: "api", name: "API" }], at: Date.UTC(2026, 11, 17), window: { start: Date.UTC(2026, 11, 20, 3), end: Date.UTC(2026, 11, 20, 5) },
};

describe("payloads", () => {
  it("builds a documented webhook body", () => {
    const p = webhookPayload(e, "d1") as Record<string, any>;
    expect(p.event).toBe("maintenance.scheduled");
    expect(p.maintenance.scheduled_start).toBe("2026-12-20T03:00:00.000Z");
    expect(p.maintenance.impact).toBeUndefined();
    expect(p.maintenance.components).toEqual([{ id: "api", name: "API" }]);
  });

  it("escapes Slack text and links the update", () => {
    const s = JSON.stringify(slackMessage(e));
    expect(s).toContain("DB &lt;upgrade&gt;");
    expect(s).toContain("5 min &amp; then");
    expect(s).toContain("<https://x.test/s/a/maintenance/m1|");
    expect(s).toContain("Sun, 20 Dec 2026 03:00 UTC");
  });

  it("builds a Teams adaptive card", () => {
    const t = teamsMessage({ ...e, kind: "incident.created", impact: "critical", window: null }) as any;
    const card = t.attachments[0].content;
    expect(card.type).toBe("AdaptiveCard");
    expect(card.body[0].style).toBe("attention");
    expect(card.body[2].facts).toContainEqual({ title: "Impact", value: "critical" });
    expect(card.actions[0].url).toBe(e.url);
  });
});
