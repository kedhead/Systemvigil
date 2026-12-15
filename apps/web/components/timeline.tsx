import type { IncidentUpdate } from "@systemvigil/core";
import { fmtDateTime } from "./status";

const LABEL: Record<string, string> = { investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved" };

export function Timeline({ updates, labels = LABEL }: { updates: IncidentUpdate[]; labels?: Record<string, string> }) {
  const sorted = [...updates].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <ol className="relative space-y-6 border-l border-slate-200 pl-6">
      {sorted.map((u) => (
        <li key={u.id} className="relative">
          <span className={`absolute -left-[31px] top-1 h-3 w-3 rounded-full ring-4 ring-white ${u.status === "resolved" ? "bg-emerald-500" : "bg-indigo-500"}`} />
          <div className="text-sm font-semibold">{labels[u.status] ?? u.status}</div>
          <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{u.message}</p>
          <time className="mt-1 block text-xs text-slate-400">{fmtDateTime(u.createdAt)}</time>
        </li>
      ))}
    </ol>
  );
}
