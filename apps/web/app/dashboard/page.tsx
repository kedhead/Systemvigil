import Link from "next/link";
import { OVERALL_HEADLINE, overallStatus } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { loadComponents, loadIncidents, loadMaintenances, loadMonitors, loadPage, loadSubscribers } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { IMPACT_COLORS, StatusBadge, StatusDot, fmtDateTime, timeAgo } from "@/components/status";

export const metadata = { title: "Overview" };

export default async function Page() {
  const s = await requireSession();
  const [page, { components }, incidents, maints, monitors, subs] = await Promise.all([
    loadPage(s), loadComponents(s), loadIncidents(s, 20), loadMaintenances(s, 20), loadMonitors(s), loadSubscribers(s),
  ]);
  const overall = overallStatus(components.map((c) => c.status));
  const open = incidents.filter((i) => i.status !== "resolved");
  const upcoming = maints.filter((m) => m.status === "scheduled" || m.status === "in_progress").sort((a, b) => a.scheduledStart - b.scheduledStart);
  const down = monitors.filter((m) => m.enabled && m.state === "down").length;
  const stats = [
    ["Components", components.length],
    ["Open incidents", open.length],
    ["Uptime checks", `${monitors.length}${down ? ` (${down} down)` : ""}`],
    ["Subscribers", subs.filter((x) => x.confirmed).length],
  ] as const;
  return (
    <>
      <PageHeader
        title={page.name}
        description="Here's how things look right now."
        actions={<><Link className="btn-secondary" href="/dashboard/maintenance/new">Schedule maintenance</Link><Link className="btn-primary" href="/dashboard/incidents/new">Report incident</Link></>}
      />
      <div className={`card mb-6 flex items-center gap-3 p-5 ${overall === "operational" ? "" : "border-amber-200"}`}>
        <StatusDot status={overall} pulse />
        <div className="font-semibold">{OVERALL_HEADLINE[overall]}</div>
        <Link href={`/s/${page.slug}`} target="_blank" className="ml-auto text-sm text-indigo-600 hover:underline">Open public page ↗</Link>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="card p-5">
            <div className="text-sm text-slate-500">{label}</div>
            <div className="mt-1 text-2xl font-semibold">{value}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card overflow-hidden">
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
            <h2 className="text-sm font-semibold">Components</h2>
            <Link href="/dashboard/components" className="text-xs text-indigo-600">Manage</Link>
          </header>
          <ul className="divide-y divide-slate-100">
            {components.map((c) => (
              <li key={c.id} className="flex items-center justify-between px-5 py-3 text-sm"><span>{c.name}</span><StatusBadge status={c.status} /></li>
            ))}
          </ul>
        </section>
        <div className="space-y-6">
          <section className="card overflow-hidden">
            <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <h2 className="text-sm font-semibold">Open incidents</h2>
              <Link href="/dashboard/incidents" className="text-xs text-indigo-600">All incidents</Link>
            </header>
            {open.length === 0 ? <p className="px-5 py-5 text-sm text-slate-500">None. All quiet.</p> : (
              <ul className="divide-y divide-slate-100">
                {open.map((i) => (
                  <li key={i.id}><Link href={`/dashboard/incidents/${i.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-slate-50">
                    <span className="flex-1 truncate font-medium">{i.title}</span>
                    <span className="text-xs text-slate-500">{timeAgo(i.createdAt)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${IMPACT_COLORS[i.impact]}`}>{i.impact}</span>
                  </Link></li>
                ))}
              </ul>
            )}
          </section>
          <section className="card overflow-hidden">
            <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
              <h2 className="text-sm font-semibold">Maintenance</h2>
              <Link href="/dashboard/maintenance" className="text-xs text-indigo-600">All maintenance</Link>
            </header>
            {upcoming.length === 0 ? <p className="px-5 py-5 text-sm text-slate-500">Nothing scheduled.</p> : (
              <ul className="divide-y divide-slate-100">
                {upcoming.map((m) => (
                  <li key={m.id}><Link href={`/dashboard/maintenance/${m.id}`} className="block px-5 py-3 text-sm hover:bg-slate-50">
                    <div className="font-medium">{m.title}{m.status === "in_progress" && <span className="ml-2 text-xs text-indigo-600">in progress</span>}</div>
                    <div className="text-xs text-slate-500">{fmtDateTime(m.scheduledStart)}</div>
                  </Link></li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
