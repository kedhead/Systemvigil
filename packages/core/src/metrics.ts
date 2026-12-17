/**
 * System metrics shown on the status page: response time from an uptime check,
 * or any number a customer sends through the API.
 *
 * Each metric doc carries its own rolled-up series (5-minute buckets for a day,
 * hourly for a week, 6-hourly for a month), so the public page needs no extra reads.
 */
import { z } from "zod";

export const METRIC_RANGES = ["day", "week", "month"] as const;
export type MetricRange = (typeof METRIC_RANGES)[number];

export const RANGE_LABELS: Record<MetricRange, string> = { day: "Day", week: "Week", month: "Month" };

/** Bucket size and how far back each series goes. */
export const RANGE_SPEC: Record<MetricRange, { bucketMs: number; spanMs: number }> = {
  day: { bucketMs: 5 * 60_000, spanMs: 86_400_000 },
  week: { bucketMs: 3_600_000, spanMs: 7 * 86_400_000 },
  month: { bucketMs: 6 * 3_600_000, spanMs: 30 * 86_400_000 },
};

/** One bucket: start time, sum and count (so averages merge exactly). */
export interface MetricBucket {
  t: number;
  s: number;
  c: number;
}

export type MetricSeries = Record<MetricRange, MetricBucket[]>;

export type MetricSource = { type: "monitor"; monitorId: string } | { type: "api" };

export interface Metric {
  id: string;
  pageId: string;
  name: string;
  /** Shown after values, e.g. "ms" or "%". */
  suffix: string;
  decimals: number;
  source: MetricSource;
  /** Hidden metrics keep collecting but aren't on the public page. */
  visible: boolean;
  order: number;
  series: MetricSeries;
  lastValue: number | null;
  lastAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export const emptySeries = (): MetricSeries => ({ day: [], week: [], month: [] });

export const metricInputSchema = z.object({
  name: z.string().trim().min(1, "Give the metric a name").max(60),
  suffix: z.string().trim().max(12),
  decimals: z.number().int().min(0).max(4),
  source: z.discriminatedUnion("type", [
    z.object({ type: z.literal("monitor"), monitorId: z.string().min(1, "Pick an uptime check") }),
    z.object({ type: z.literal("api") }),
  ]),
  visible: z.boolean(),
});
export type MetricInput = z.infer<typeof metricInputSchema>;

/** How far ahead of the server clock a sent point may be (clock skew). */
const FUTURE_SLACK_MS = 5 * 60_000;

export function pointProblem(t: number, now: number): string | null {
  if (!Number.isFinite(t)) return "timestamp is not a valid time";
  if (t > now + FUTURE_SLACK_MS) return "timestamp is in the future";
  if (t < now - RANGE_SPEC.month.spanMs) return "timestamp is more than 30 days old";
  return null;
}

/** Add points to a series. Pure: returns a new series with old buckets trimmed. */
export function addPoints(series: MetricSeries, points: Array<{ t: number; v: number }>, now: number): MetricSeries {
  const out = {} as MetricSeries;
  for (const range of METRIC_RANGES) {
    const { bucketMs, spanMs } = RANGE_SPEC[range];
    const map = new Map((series[range] ?? []).map((b) => [b.t, { ...b }]));
    for (const p of points) {
      if (!Number.isFinite(p.v)) continue;
      const t = Math.floor(p.t / bucketMs) * bucketMs;
      const b = map.get(t);
      if (b) {
        b.s += p.v;
        b.c += 1;
      } else map.set(t, { t, s: p.v, c: 1 });
    }
    const cutoff = Math.floor((now - spanMs) / bucketMs) * bucketMs;
    out[range] = [...map.values()].filter((b) => b.t >= cutoff && b.t <= now + FUTURE_SLACK_MS).sort((a, b) => a.t - b.t);
  }
  return out;
}

export interface ChartPoint {
  t: number;
  v: number | null;
}

/**
 * Evenly spaced points for a range, oldest first. Buckets with no data are null,
 * so the chart shows a gap rather than drawing across missing time.
 */
export function chartPoints(series: MetricSeries, range: MetricRange, now: number): ChartPoint[] {
  const { bucketMs, spanMs } = RANGE_SPEC[range];
  const end = Math.floor(now / bucketMs) * bucketMs;
  const start = end - spanMs + bucketMs;
  const byT = new Map((series[range] ?? []).map((b) => [b.t, b]));
  const out: ChartPoint[] = [];
  for (let t = start; t <= end; t += bucketMs) {
    const b = byT.get(t);
    out.push({ t, v: b && b.c ? b.s / b.c : null });
  }
  return out;
}

/**
 * Line through the buckets that have data. Short runs of empty buckets are
 * bridged (data sent every 10 minutes leaves every other 5-minute bucket empty);
 * a gap well beyond the usual spacing breaks the line so outages stay visible.
 */
export function lineSegments(ys: Array<number | null>): number[][] {
  const idx = ys.flatMap((y, i) => (y === null ? [] : [i]));
  const gaps = idx.slice(1).map((v, k) => v - idx[k]!).sort((a, b) => a - b);
  const typical = gaps.length ? gaps[Math.floor(gaps.length / 2)]! : 1;
  const maxGap = Math.max(4, typical * 3);
  const segs: number[][] = [];
  for (const i of idx) {
    const cur = segs.at(-1);
    if (cur && i - cur.at(-1)! <= maxGap) cur.push(i);
    else segs.push([i]);
  }
  return segs;
}

/** Average over a range (weighted by sample count). */
export function rangeAverage(series: MetricSeries, range: MetricRange, now: number): number | null {
  const cutoff = now - RANGE_SPEC[range].spanMs;
  let s = 0;
  let c = 0;
  for (const b of series[range] ?? []) {
    if (b.t < cutoff) continue;
    s += b.s;
    c += b.c;
  }
  return c ? s / c : null;
}

export function formatMetric(v: number | null, m: Pick<Metric, "decimals" | "suffix">): string {
  if (v === null || !Number.isFinite(v)) return "–";
  const n = v.toLocaleString("en-US", { minimumFractionDigits: m.decimals, maximumFractionDigits: m.decimals });
  return m.suffix ? `${n}${m.suffix === "%" ? "" : " "}${m.suffix}` : n;
}

/** "Nice" axis ticks: 0 up to a round max above the data. */
export function niceMax(max: number): number {
  if (!(max > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(max));
  for (const step of [1, 2, 2.5, 5, 10]) {
    if (step * exp >= max) return step * exp;
  }
  return 10 * exp;
}

/** What the public page needs from a metric (series trimmed of internals). */
export interface PublicMetric {
  id: string;
  name: string;
  suffix: string;
  decimals: number;
  series: MetricSeries;
}

export const apiMetricPointsSchema = z.union([
  z.object({ value: z.number(), timestamp: z.iso.datetime({ offset: true }).optional() }),
  z.object({
    points: z
      .array(z.object({ value: z.number(), timestamp: z.iso.datetime({ offset: true }).optional() }))
      .min(1)
      .max(500),
  }),
]);
