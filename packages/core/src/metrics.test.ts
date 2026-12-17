import { describe, expect, it } from "vitest";
import { addPoints, chartPoints, emptySeries, formatMetric, niceMax, pointProblem, rangeAverage, RANGE_SPEC } from "./metrics";

const NOW = Date.UTC(2026, 11, 17, 12, 7, 30);

describe("addPoints", () => {
  it("buckets per range and merges sums", () => {
    let s = emptySeries();
    s = addPoints(s, [{ t: NOW - 60_000, v: 100 }, { t: NOW - 30_000, v: 200 }], NOW);
    s = addPoints(s, [{ t: NOW, v: 300 }], NOW);
    expect(s.day).toEqual([{ t: Date.UTC(2026, 11, 17, 12, 5), s: 600, c: 3 }]);
    expect(s.week).toEqual([{ t: Date.UTC(2026, 11, 17, 12), s: 600, c: 3 }]);
    expect(s.month).toEqual([{ t: Date.UTC(2026, 11, 17, 12), s: 600, c: 3 }]);
  });
  it("trims buckets that fall out of each range", () => {
    const old = NOW - 2 * 86_400_000;
    const s = addPoints(emptySeries(), [{ t: old, v: 5 }, { t: NOW, v: 7 }], NOW);
    expect(s.day.map((b) => b.s)).toEqual([7]);
    expect(s.week.map((b) => b.s)).toEqual([5, 7]);
  });
  it("keeps buckets sorted when points arrive out of order", () => {
    const s = addPoints(emptySeries(), [{ t: NOW, v: 1 }, { t: NOW - 3_600_000, v: 2 }], NOW);
    expect(s.day.map((b) => b.s)).toEqual([2, 1]);
  });
  it("ignores non-finite values", () => {
    expect(addPoints(emptySeries(), [{ t: NOW, v: Number.NaN }], NOW).day).toEqual([]);
  });
});

describe("chartPoints", () => {
  it("returns a full evenly spaced grid with gaps as null", () => {
    const s = addPoints(emptySeries(), [{ t: NOW, v: 10 }, { t: NOW, v: 20 }], NOW);
    const pts = chartPoints(s, "day", NOW);
    expect(pts).toHaveLength(RANGE_SPEC.day.spanMs / RANGE_SPEC.day.bucketMs);
    expect(pts.at(-1)).toEqual({ t: Date.UTC(2026, 11, 17, 12, 5), v: 15 });
    expect(pts[0]!.v).toBeNull();
  });
});

describe("rangeAverage", () => {
  it("weights by sample count", () => {
    const s = addPoints(emptySeries(), [{ t: NOW, v: 10 }, { t: NOW, v: 20 }, { t: NOW - 3_600_000, v: 60 }], NOW);
    expect(rangeAverage(s, "day", NOW)).toBe(30);
    expect(rangeAverage(emptySeries(), "day", NOW)).toBeNull();
  });
});

describe("formatting", () => {
  it("formats with suffix and decimals", () => {
    expect(formatMetric(1234.5, { decimals: 0, suffix: "ms" })).toBe("1,235 ms");
    expect(formatMetric(99.95, { decimals: 1, suffix: "%" })).toBe("100.0%");
    expect(formatMetric(null, { decimals: 0, suffix: "ms" })).toBe("–");
  });
  it("picks round axis maxima", () => {
    expect(niceMax(0)).toBe(1);
    expect(niceMax(87)).toBe(100);
    expect(niceMax(130)).toBe(200);
    expect(niceMax(240)).toBe(250);
    expect(niceMax(0.3)).toBeCloseTo(0.5);
  });
  it("rejects bad timestamps", () => {
    expect(pointProblem(NOW + 10 * 60_000, NOW)).toMatch(/future/);
    expect(pointProblem(NOW - 31 * 86_400_000, NOW)).toMatch(/30 days/);
    expect(pointProblem(NOW, NOW)).toBeNull();
  });
});

describe("lineSegments", () => {
  it("bridges the usual spacing and breaks on long gaps", async () => {
    const { lineSegments } = await import("./metrics");
    const every2 = [1, null, 2, null, 3, null, 4];
    expect(lineSegments(every2)).toEqual([[0, 2, 4, 6]]);
    const outage = [1, 2, 3, null, null, null, null, null, null, 4, 5];
    expect(lineSegments(outage)).toEqual([[0, 1, 2], [9, 10]]);
    expect(lineSegments([null, null])).toEqual([]);
  });
});
