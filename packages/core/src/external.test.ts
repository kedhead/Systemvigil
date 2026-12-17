import { describe, expect, it } from "vitest";
import {
  impactForStatus,
  normalizeStatusPageUrl,
  parseStatuspageSummary,
  readVendorStatus,
  vendorAction,
  vendorComponentOptions,
} from "./external";

const summary = parseStatuspageSummary({
  page: { id: "p", name: "GitHub", url: "https://www.githubstatus.com", extra: 1 },
  status: { indicator: "minor", description: "Minor Service Outage" },
  components: [
    { id: "api", name: "API Requests", status: "operational", group: false, group_id: null, position: 2 },
    { id: "act", name: "Actions", status: "degraded_performance", group: false, group_id: null, position: 1 },
    { id: "grp", name: "Storage", status: "operational", group: true, group_id: null, position: 3 },
    { id: "s1", name: "US", status: "operational", group: false, group_id: "grp", position: 1 },
    { id: "s2", name: "EU", status: "major_outage", group: false, group_id: "grp", position: 2 },
  ],
  incidents: [
    { id: "i1", name: "Storage EU down", status: "investigating", impact: "major", shortlink: "https://stspg.io/x", components: [{ id: "s2" }] },
    { id: "i0", name: "Old", status: "resolved", components: [{ id: "api" }] },
  ],
});

describe("normalizeStatusPageUrl", () => {
  it("accepts bare hosts, trailing slashes and API URLs", () => {
    expect(normalizeStatusPageUrl("githubstatus.com")).toEqual({ pageUrl: "https://githubstatus.com", summaryUrl: "https://githubstatus.com/api/v2/summary.json" });
    expect(normalizeStatusPageUrl(" https://WWW.githubstatus.com/ ").pageUrl).toBe("https://www.githubstatus.com");
    expect(normalizeStatusPageUrl("https://status.x.io/api/v2/summary.json").pageUrl).toBe("https://status.x.io");
  });
  it("rejects http, ports, credentials and junk", () => {
    expect(() => normalizeStatusPageUrl("http://x.com")).toThrow(/https/);
    expect(() => normalizeStatusPageUrl("https://x.com:8443")).toThrow(/port/);
    expect(() => normalizeStatusPageUrl("https://a:b@x.com")).toThrow(/user name/);
    expect(() => normalizeStatusPageUrl("")).toThrow();
  });
});

describe("parseStatuspageSummary", () => {
  it("rejects pages that aren't Statuspage", () => {
    expect(() => parseStatuspageSummary({ hello: 1 })).toThrow(/Statuspage/);
    expect(() => parseStatuspageSummary("<html>")).toThrow();
  });
});

describe("vendorComponentOptions", () => {
  it("lists in vendor order with group children under their group", () => {
    expect(vendorComponentOptions(summary).map((o) => [o.name, o.groupName, o.status])).toEqual([
      ["Actions", null, "degraded"],
      ["API Requests", null, "operational"],
      ["Storage", null, "operational"],
      ["US", "Storage", "operational"],
      ["EU", "Storage", "major_outage"],
    ]);
  });
});

describe("readVendorStatus", () => {
  it("whole page follows the indicator", () => {
    const r = readVendorStatus(summary);
    expect(r.status).toBe("degraded");
    expect(r.incident?.name).toBe("Storage EU down");
  });
  it("one component, with its own incident only", () => {
    expect(readVendorStatus(summary, "act")).toMatchObject({ status: "degraded", label: "GitHub Actions", incident: null });
    expect(readVendorStatus(summary, "api").status).toBe("operational");
  });
  it("a group is the worst of its children and picks up their incidents", () => {
    const r = readVendorStatus(summary, "grp");
    expect(r.status).toBe("major_outage");
    expect(r.incident).toEqual({ name: "Storage EU down", link: "https://stspg.io/x" });
  });
  it("throws when the component disappears", () => {
    expect(() => readVendorStatus(summary, "gone")).toThrow(/no longer/);
  });
});

describe("vendorAction", () => {
  const auto = { autoIncident: true, openIncident: false };
  it("does nothing when nothing changed", () => {
    expect(vendorAction("degraded", "degraded", auto)).toEqual({ kind: "none" });
    expect(vendorAction(null, "operational", auto)).toEqual({ kind: "none" });
  });
  it("opens, updates and resolves incidents", () => {
    expect(vendorAction(null, "major_outage", auto)).toEqual({ kind: "open_incident", status: "major_outage" });
    expect(vendorAction("degraded", "major_outage", { autoIncident: true, openIncident: true })).toEqual({ kind: "update_incident", status: "major_outage", worse: true });
    expect(vendorAction("major_outage", "degraded", { autoIncident: true, openIncident: true })).toMatchObject({ worse: false });
    expect(vendorAction("degraded", "operational", { autoIncident: true, openIncident: true })).toEqual({ kind: "resolve_incident", then: "operational" });
    expect(vendorAction("degraded", "maintenance", { autoIncident: true, openIncident: true })).toEqual({ kind: "resolve_incident", then: "maintenance" });
  });
  it("maintenance never opens an incident", () => {
    expect(vendorAction("operational", "maintenance", auto)).toEqual({ kind: "set_status", status: "maintenance" });
  });
  it("without auto incidents, just mirrors the status", () => {
    const off = { autoIncident: false, openIncident: false };
    expect(vendorAction("operational", "partial_outage", off)).toEqual({ kind: "set_status", status: "partial_outage" });
    expect(vendorAction("partial_outage", "operational", off)).toEqual({ kind: "clear_status" });
  });
  it("maps impact", () => {
    expect(impactForStatus("major_outage")).toBe("critical");
    expect(impactForStatus("degraded")).toBe("minor");
  });
});
