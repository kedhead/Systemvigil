import { describe, expect, it } from "vitest";
import { deviceInputSchema, pushContent } from "./push";

const ref = { orgId: "o", pageId: "p", refId: "i1" };

describe("pushContent", () => {
  it("leads with impact and event, links to the incident", () => {
    const c = pushContent({ kind: "incident.created", impact: "major", title: "API errors", message: "We're looking into it.", pageName: "Acme", affected: ["API"], ref });
    expect(c.title).toBe("Major incident: API errors");
    expect(c.body).toBe("We're looking into it.");
    expect(c.data).toEqual({ type: "incident", kind: "incident.created", orgId: "o", pageId: "p", id: "i1" });
    expect(c.urgent).toBe(false);
  });
  it("marks open critical incidents urgent, not resolved ones", () => {
    const upd = pushContent({ kind: "incident.updated", impact: "critical", title: "x", message: "", pageName: "Acme", affected: [], ref });
    expect(upd.urgent).toBe(true);
    expect(upd.title).toBe("Critical update: x");
    const done = pushContent({ kind: "incident.resolved", impact: "critical", title: "x", message: "", pageName: "Acme", affected: ["API"], ref });
    expect(done.urgent).toBe(false);
    expect(done.title).toBe("Resolved: x");
    expect(done.body).toBe("Affected: API");
  });
  it("tags internal events and clips long text", () => {
    const c = pushContent({ kind: "maintenance.started", impact: "none", title: "DB upgrade", message: "a".repeat(500), pageName: "Acme", internal: true, affected: [], ref });
    expect(c.title).toBe("[Internal] Maintenance started: DB upgrade");
    expect(c.body.length).toBe(240);
    expect(c.data.type).toBe("maintenance");
  });
});

describe("deviceInputSchema", () => {
  it("accepts a normal registration and rejects odd ids", () => {
    expect(deviceInputSchema.parse({ deviceId: "abc12345-XYZ", token: "t".repeat(40), platform: "ios" }).enabled).toBe(true);
    expect(() => deviceInputSchema.parse({ deviceId: "../x", token: "t".repeat(40), platform: "ios" })).toThrow();
  });
});
