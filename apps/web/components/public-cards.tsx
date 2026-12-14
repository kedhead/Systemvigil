import Link from "next/link";
import type { Incident, Maintenance } from "@systemvigil/core";
import { fmtDateTime, timeAgo } from "./status";

const IMPACT_BORDER: Record<string, string> = {
  none: "border-l-slate-400",
  minor: "border-l-yellow-400",
  major: "border-l-orange-500",
  critical: "border-l-rose-500",
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace("_", " ");

export function IncidentCard({ incident, slug }: { incident: Incident; slug: string }) {
  const latest = [...incident.updates].sort((a, b) => b.createdAt - a.createdAt)[0];
  return (
    <Link href={`/s/${slug}/incidents/${incident.id}`} className={`block rounded-2xl border border-l-4 border-slate-200 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900 ${IMPACT_BORDER[incident.impact]}`}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{incident.title}</h3>
        <span className="shrink-0 text-xs text-slate-500">{timeAgo(incident.updatedAt)}</span>
      </div>
      {latest && (
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          <span className="font-semibold text-slate-800 dark:text-slate-100">{cap(latest.status)}</span> · {latest.message}
        </p>
      )}
    </Link>
  );
}

export function MaintenanceCard({ m, slug }: { m: Maintenance; slug: string }) {
  return (
    <Link href={`/s/${slug}/maintenance/${m.id}`} className="block rounded-2xl border border-l-4 border-slate-200 border-l-sky-500 bg-white p-5 shadow-sm transition hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{m.title}</h3>
        <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800">{m.status === "in_progress" ? "In progress" : "Scheduled"}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">{fmtDateTime(m.scheduledStart)} → {fmtDateTime(m.scheduledEnd)}</p>
      {m.description && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{m.description}</p>}
    </Link>
  );
}
