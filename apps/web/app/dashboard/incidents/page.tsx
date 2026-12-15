import Link from "next/link";
import { requireSession } from "@/lib/session";
import { loadIncidents } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { IMPACT_COLORS, timeAgo } from "@/components/status";
import type { Incident } from "@systemvigil/core";

export const metadata = { title: "Incidents" };

function List({ items, empty }: { items: Incident[]; empty: string }) {
  if (!items.length) return <p className="px-5 py-6 text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {items.map((i) => (
        <li key={i.id}>
          <Link href={`/dashboard/incidents/${i.id}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50">
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{i.title}</div>
              <div className="text-xs text-slate-500">
                {i.status} · started {timeAgo(i.createdAt)}{i.autoCreatedByMonitorId ? " · opened by uptime check" : ""}
              </div>
            </div>
            {i.internal && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">internal</span>}
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${IMPACT_COLORS[i.impact]}`}>{i.impact}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default async function Page() {
  const s = await requireSession();
  const incidents = await loadIncidents(s);
  const open = incidents.filter((i) => i.status !== "resolved");
  const past = incidents.filter((i) => i.status === "resolved");
  return (
    <>
      <PageHeader title="Incidents" description="Communicate outages and degradations." actions={<Link className="btn-primary" href="/dashboard/incidents/new">Report incident</Link>} />
      <section className="card mb-6 overflow-hidden">
        <h2 className="border-b border-slate-100 px-5 py-3 text-sm font-semibold">Open</h2>
        <List items={open} empty="No open incidents. Nice." />
      </section>
      <section className="card overflow-hidden">
        <h2 className="border-b border-slate-100 px-5 py-3 text-sm font-semibold">Resolved</h2>
        <List items={past} empty="Nothing here yet." />
      </section>
    </>
  );
}
