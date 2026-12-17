"use client";
import { useMemo, useRef, useState } from "react";
import {
  METRIC_RANGES,
  RANGE_LABELS,
  RANGE_SPEC,
  chartPoints,
  formatMetric,
  lineSegments,
  niceMax,
  rangeAverage,
  type MetricRange,
  type PublicMetric,
} from "@systemvigil/core";

const W = 600;
const H = 120;

const AGO: Record<MetricRange, string> = { day: "24 hours ago", week: "7 days ago", month: "30 days ago" };

function fmtTime(t: number, range: MetricRange) {
  const d = new Date(t);
  return range === "day"
    ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function linePath(xs: number[], ys: Array<number | null>, segs: number[][]) {
  return segs
    .filter((s) => s.length > 1)
    .map((s) => s.map((i, k) => `${k ? "L" : "M"}${xs[i]!.toFixed(1)},${ys[i]!.toFixed(1)}`).join(""))
    .join("");
}

function MetricChart({ m, range, now }: { m: PublicMetric; range: MetricRange; now: number }) {
  const pts = useMemo(() => chartPoints(m.series, range, now), [m.series, range, now]);
  const values = pts.map((p) => p.v).filter((v): v is number => v !== null);
  const max = niceMax(values.length ? Math.max(...values) : 0);
  const avg = rangeAverage(m.series, range, now);
  const tickDecimals = Number.isInteger(max / 2) ? 0 : Math.max(1, Math.min(m.decimals, 4));
  const xs = pts.map((_, i) => (pts.length === 1 ? W : (i / (pts.length - 1)) * W));
  const ys = useMemo(() => pts.map((p) => (p.v === null ? null : H - (p.v / max) * H)), [pts, max]);
  const segs = useMemo(() => lineSegments(ys), [ys]);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const onMove = (e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const i = Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };
  const h = hover !== null ? pts[hover] : null;
  const hx = hover !== null ? (xs[hover]! / W) * 100 : 0;

  return (
    <div className="px-5 py-4">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <div className="font-medium">{m.name}</div>
        <div className="text-right">
          <span className="text-lg font-semibold tabular-nums">{formatMetric(avg, m)}</span>
          <span className="ml-1.5 text-xs text-slate-500">avg</span>
        </div>
      </div>
      <div className="flex gap-2">
        <div className="relative w-12 shrink-0 text-right text-[11px] tabular-nums text-slate-400" style={{ height: H }} aria-hidden>
          {values.length > 0 && [1, 0.5, 0].map((f) => (
            <span key={f} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(1 - f) * 100}%` }}>
              {f ? formatMetric(max * f, { decimals: tickDecimals, suffix: "" }) : "0"}
            </span>
          ))}
        </div>
        <div
          ref={box}
          className="relative min-w-0 flex-1 touch-none"
          style={{ height: H }}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
          aria-label={`${m.name}, ${RANGE_LABELS[range].toLowerCase()} view: average ${formatMetric(avg, m)}${values.length ? `, low ${formatMetric(Math.min(...values), m)}, high ${formatMetric(Math.max(...values), m)}` : ", no data yet"}.`}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
            {[0, 0.5, 1].map((f) => (
              <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} className="stroke-slate-100 dark:stroke-slate-800" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {segs.filter((sg) => sg.length === 1).map(([i]) => (
              <line key={i} x1={xs[i!]} x2={xs[i!]} y1={ys[i!]!} y2={ys[i!]!} stroke="var(--brand, #4f46e5)" strokeWidth={4} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            ))}
            <path d={linePath(xs, ys, segs)} fill="none" stroke="var(--brand, #4f46e5)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          {!values.length && <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400">No data yet</div>}
          {h && (
            <>
              <div className="pointer-events-none absolute inset-y-0 w-px bg-slate-300 dark:bg-slate-600" style={{ left: `${hx}%` }} />
              {ys[hover!] !== null && (
                <div
                  className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white dark:border-slate-900"
                  style={{ left: `${hx}%`, top: `${(ys[hover!]! / H) * 100}%`, background: "var(--brand, #4f46e5)" }}
                />
              )}
              <div
                className="pointer-events-none absolute -top-2 z-10 -translate-y-full whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow dark:bg-slate-700"
                style={{ left: `${hx}%`, transform: `translate(${hx > 70 ? "-100%" : hx < 30 ? "0" : "-50%"}, -100%)` }}
              >
                <span className="font-semibold tabular-nums">{formatMetric(h.v, m)}</span>
                <span className="ml-1.5 text-slate-300">{fmtTime(h.t, range)}{RANGE_SPEC[range].bucketMs > 300_000 ? " (avg)" : ""}</span>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="ml-14 mt-1 flex justify-between text-[11px] text-slate-400" aria-hidden>
        <span>{AGO[range]}</span>
        <span>Now</span>
      </div>
    </div>
  );
}

export function MetricsPanel({ metrics, now }: { metrics: PublicMetric[]; now: number }) {
  const [range, setRange] = useState<MetricRange>("day");
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">System metrics</h2>
        <div role="tablist" aria-label="Time range" className="flex rounded-lg bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
          {METRIC_RANGES.map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={range === r}
              onClick={() => setRange(r)}
              className={`rounded-md px-2.5 py-1 font-medium ${range === r ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"}`}
            >
              {RANGE_LABELS[r]}
            </button>
          ))}
        </div>
      </div>
      <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
        {metrics.map((m) => <MetricChart key={m.id} m={m} range={range} now={now} />)}
      </div>
    </section>
  );
}
