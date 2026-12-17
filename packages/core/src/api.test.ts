import { describe, expect, it } from "vitest";
import {
  apiCreateIncidentSchema,
  apiCreateMaintenanceSchema,
  apiKeyFromHeaders,
  formatApiKey,
  incidentToApi,
  parseApiKey,
  rateLimit,
} from "./api";

const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });

describe("api keys", () => {
  it("round-trips the key format", () => {
    const key = formatApiKey("a".repeat(20), "b".repeat(43));
    expect(parseApiKey(key)).toEqual({ id: "a".repeat(20), secret: "b".repeat(43) });
    expect(parseApiKey(`  ${key} `)).not.toBeNull();
  });
  it("rejects junk", () => {
    for (const k of ["", "sv_short_x", "sk_live_123", `sv_${"a".repeat(20)}_short`, null]) expect(parseApiKey(k)).toBeNull();
  });
  it("reads Bearer and X-API-Key", () => {
    expect(apiKeyFromHeaders(h({ authorization: "Bearer sv_x" }))).toBe("sv_x");
    expect(apiKeyFromHeaders(h({ authorization: "bearer   sv_y " }))).toBe("sv_y");
    expect(apiKeyFromHeaders(h({ "x-api-key": "sv_z" }))).toBe("sv_z");
    expect(apiKeyFromHeaders(h({ authorization: "Basic abc" }))).toBeNull();
    expect(apiKeyFromHeaders(h({}))).toBeNull();
  });
});

describe("request schemas", () => {
  it("fills incident defaults", () => {
    const v = apiCreateIncidentSchema.parse({ title: "API down", message: "Looking" });
    expect(v).toMatchObject({ status: "investigating", impact: "minor", component_ids: [], component_status: "degraded", notify: true, internal: false });
  });
  it("rejects unknown statuses", () => {
    expect(apiCreateIncidentSchema.safeParse({ title: "x", message: "y", status: "on_fire" }).success).toBe(false);
  });
  it("parses ISO maintenance windows and checks order", () => {
    const v = apiCreateMaintenanceSchema.parse({ title: "DB", scheduled_start: "2027-01-02T03:00:00Z", scheduled_end: "2027-01-02T05:00:00+00:00" });
    expect(v.scheduled_end - v.scheduled_start).toBe(2 * 3600_000);
    expect(apiCreateMaintenanceSchema.safeParse({ title: "DB", scheduled_start: "2027-01-02T05:00:00Z", scheduled_end: "2027-01-02T03:00:00Z" }).success).toBe(false);
    expect(apiCreateMaintenanceSchema.safeParse({ title: "DB", scheduled_start: "tomorrow", scheduled_end: "2027-01-02T03:00:00Z" }).success).toBe(false);
  });
});

describe("responses", () => {
  it("serializes incidents newest update first", () => {
    const out = incidentToApi({
      id: "i1", title: "T", status: "monitoring", impact: "major", componentIds: ["c1"], componentStatus: "partial_outage",
      createdAt: 0, updatedAt: 2000, resolvedAt: null,
      updates: [{ id: "u1", status: "investigating", message: "a", createdAt: 1000 }, { id: "u2", status: "monitoring", message: "b", createdAt: 2000 }],
    } as never);
    expect(out.updates.map((u) => u.id)).toEqual(["u2", "u1"]);
    expect(out.resolved_at).toBeNull();
    expect(out.updated_at).toBe("1970-01-01T00:00:02.000Z");
  });
});

describe("rateLimit", () => {
  it("allows up to the limit per window", () => {
    let hits: number[] = [];
    for (let i = 0; i < 3; i++) {
      const r = rateLimit(hits, 1000 + i, 3);
      expect(r.ok).toBe(true);
      hits = r.hits;
    }
    const blocked = rateLimit(hits, 2000, 3);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfter).toBe(59);
    expect(rateLimit(hits, 61_001, 3).ok).toBe(true);
  });
});
