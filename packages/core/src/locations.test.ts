import { describe, expect, it } from "vitest";
import { affectsComponent, applyStatus, derivedStatus, locationInputSchema, locationRollup, locationSuffix, rollupStatus } from "./locations";

const located = { status: "operational" as const, locationIds: ["us", "eu"], locationStatus: { us: "operational" as const, eu: "operational" as const } };
const global: { status: "operational"; locationIds?: string[] } = { status: "operational" };

describe("applyStatus", () => {
  it("sets a global component directly", () => {
    expect(applyStatus(global, "major_outage")).toEqual({ status: "major_outage" });
  });
  it("sets only the targeted locations and rolls up the worst", () => {
    expect(applyStatus(located, "partial_outage", ["eu"])).toEqual({ status: "partial_outage", locationStatus: { us: "operational", eu: "partial_outage" } });
  });
  it("sets every location when none are targeted", () => {
    expect(applyStatus(located, "degraded").locationStatus).toEqual({ us: "degraded", eu: "degraded" });
  });
  it("ignores locations the component doesn't have", () => {
    expect(applyStatus(located, "major_outage", ["apac"])).toEqual({ status: "operational", locationStatus: { us: "operational", eu: "operational" } });
  });
});

describe("affectsComponent", () => {
  it("matches global components and overlapping locations only", () => {
    expect(affectsComponent(global, ["eu"])).toBe(true);
    expect(affectsComponent(located, ["eu"])).toBe(true);
    expect(affectsComponent(located, ["apac"])).toBe(false);
    expect(affectsComponent(located, [])).toBe(true);
  });
});

describe("derivedStatus", () => {
  it("applies incidents and maintenance per location", () => {
    const out = derivedStatus("c1", located,
      [{ componentIds: ["c1"], componentStatus: "major_outage", locationIds: ["us"] }],
      [{ componentIds: ["c1"], locationIds: ["eu"] }]);
    expect(out).toEqual({ status: "major_outage", locationStatus: { us: "major_outage", eu: "maintenance" } });
  });
  it("treats items without locations as covering all of them", () => {
    expect(derivedStatus("c1", located, [{ componentIds: ["c1"], componentStatus: "degraded" }], []).locationStatus).toEqual({ us: "degraded", eu: "degraded" });
  });
  it("works for global components", () => {
    expect(derivedStatus("c1", global, [{ componentIds: ["c1"], componentStatus: "degraded", locationIds: ["eu"] }], [])).toEqual({ status: "degraded" });
    expect(derivedStatus("c2", global, [{ componentIds: ["c1"], componentStatus: "degraded" }], [])).toEqual({ status: "operational" });
  });
});

describe("rollups and text", () => {
  it("rolls up a location across components", () => {
    const r = locationRollup([{ id: "us" }, { id: "eu" }, { id: "apac" }], [{ ...located, ...applyStatus(located, "degraded", ["eu"]) }, { ...located, locationIds: ["us"] }]);
    expect(r).toEqual({ us: { status: "operational", components: 2 }, eu: { status: "degraded", components: 1 }, apac: { status: "operational", components: 0 } });
  });
  it("picks the worst", () => {
    expect(rollupStatus(["a", "b"], { a: "maintenance", b: "degraded" })).toBe("degraded");
    expect(rollupStatus(["a"], {})).toBe("operational");
  });
  it("names targeted locations", () => {
    expect(locationSuffix(["eu"], [{ id: "eu", name: "EU West" }])).toBe(" (EU West)");
    expect(locationSuffix([], [])).toBe("");
  });
  it("needs both coordinates or neither", () => {
    expect(locationInputSchema.safeParse({ name: "US", detail: "", lat: 38.9, lng: null }).success).toBe(false);
    expect(locationInputSchema.safeParse({ name: "US", detail: "", lat: null, lng: null }).success).toBe(true);
    expect(locationInputSchema.safeParse({ name: "US", detail: "", lat: 95, lng: 0 }).success).toBe(false);
  });
});
