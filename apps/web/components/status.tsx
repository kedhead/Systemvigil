import { STATUS_LABELS, dayLevel, uptimePercent, aggregateUptime, type ComponentStatus, type UptimeDay, type IncidentImpact } from "@systemvigil/core";

export const STATUS_COLORS: Record<ComponentStatus, { dot: string; text: string; bg: string }> = {
  operational: { dot: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50" },
  degraded: { dot: "bg-yellow-400", text: "text-yellow-700", bg: "bg-yellow-50" },
  partial_outage: { dot: "bg-orange-500", text: "text-orange-700", bg: "bg-orange-50" },
  major_outage: { dot: "bg-rose-500", text: "text-rose-700", bg: "bg-rose-50" },
  maintenance: { dot: "bg-sky-500", text: "text-sky-700", bg: "bg-sky-50" },
};

export const IMPACT_COLORS: Record<IncidentImpact, string> = {
  none: "bg-slate-100 text-slate-700",
  minor: "bg-yellow-100 text-yellow-800",
  major: "bg-orange-100 text-orange-800",
  critical: "bg-rose-100 text-rose-800",
};

export function StatusDot({ status, pulse }: { status: ComponentStatus; pulse?: boolean }) {
  const c = STATUS_COLORS[status];
  return (
    <span className="relative inline-flex h-2.5 w-2.5">
      {pulse && status !== "operational" && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full ${c.dot} opacity-60`} />}
      <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${c.dot}`} />
    </span>
  );
}

export function StatusBadge({ status }: { status: ComponentStatus }) {
  const c = STATUS_COLORS[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${c.bg} ${c.text}`}>
      <StatusDot status={status} />
      {STATUS_LABELS[status]}
    </span>
  );
}

const LEVEL_BG = {
  none: "bg-slate-200",
  ok: "bg-emerald-500",
  maintenance: "bg-sky-400",
  degraded: "bg-yellow-400",
  partial: "bg-orange-500",
  major: "bg-rose-500",
} as const;

function fmtDay(d: string) {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function UptimeBars({ days }: { days: UptimeDay[] }) {
  const pct = aggregateUptime(days);
  return (
    <div>
      <div className="flex h-8 items-stretch gap-[2px]" role="img" aria-label={`90-day uptime ${pct == null ? "no data" : pct.toFixed(2) + "%"}`}>
        {days.map((d) => {
          const lvl = dayLevel(d);
          const p = uptimePercent(d);
          return (
            <div key={d.date} className="group relative flex-1">
              <div className={`h-full rounded-[2px] ${LEVEL_BG[lvl]} transition group-hover:opacity-70`} />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-xs text-white shadow-lg group-hover:block">
                {fmtDay(d.date)} · {p == null ? "No data" : `${p.toFixed(2)}%`}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-slate-500">
        <span>90 days ago</span>
        <span>{pct == null ? "No data yet" : `${pct.toFixed(2)}% uptime`}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden>
        <rect width="24" height="24" rx="7" fill="#4f46e5" />
        <path d="M5 12.5h3l2-5 4 10 2-5h3" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      System Vigil
    </span>
  );
}

export function timeAgo(ms: number, now = Date.now()) {
  const s = Math.round((now - ms) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function fmtDateTime(ms: number) {
  return new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
}
