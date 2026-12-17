import { describe, expect, it } from "vitest";
import { auditArea, auditToCsv, auditVerb } from "./audit";

describe("audit helpers", () => {
  it("names areas and verbs", () => {
    expect(auditArea("invite.sent")).toBe("Members");
    expect(auditArea("weird.thing")).toBe("Other");
    expect(auditVerb("incident.update_posted")).toBe("Posted an update on");
    expect(auditVerb("monitor.turned_off")).toBe("Turned off");
  });

  it("exports CSV with quoting and formula guards", () => {
    const csv = auditToCsv([
      { id: "1", at: Date.UTC(2026, 11, 17), actorUid: null, actorEmail: null, via: "system", action: "incident.created", target: { type: "incident", id: "i1", name: '=HYPERLINK("x")' }, details: { impact: "major" } },
    ]);
    const [head, row] = csv.trim().split("\r\n");
    expect(head).toMatch(/^time_utc,actor/);
    expect(row).toContain('"2026-12-17T00:00:00.000Z","System","system","Incidents"');
    expect(row).toContain(`"'=HYPERLINK(""x"")"`);
    expect(row).toContain('"impact=major"');
  });
});
