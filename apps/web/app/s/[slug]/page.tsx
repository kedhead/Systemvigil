import { OVERALL_HEADLINE, STATUS_LABELS, hasFeature, hasLocations, locationRollup, statusByLocation, type PageLocation, type PageSummary } from "@systemvigil/core";
import { getEntitlements, publicMetrics } from "@systemvigil/db";
import { LocationMap } from "@/components/location-map";
import { loadPublic } from "@/lib/public";
import { MetricsPanel } from "@/components/metrics-panel";
import { STATUS_COLORS, StatusDot, UptimeBars, timeAgo } from "@/components/status";
import { IncidentCard, MaintenanceCard } from "@/components/public-cards";

export const revalidate = 15;

const BANNER: Record<string, string> = {
  operational: "bg-emerald-500",
  maintenance: "bg-sky-500",
  degraded: "bg-yellow-500",
  partial_outage: "bg-orange-500",
  major_outage: "bg-rose-600",
};

function LocationList({ c, locations }: { c: PageSummary["components"][number]; locations: PageLocation[] }) {
  const byLoc = statusByLocation(c);
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
      {(c.locationIds ?? []).map((id) => {
        const l = locations.find((x) => x.id === id);
        if (!l) return null;
        const s = byLoc[id]!;
        return (
          <span key={id} className="flex items-center gap-1.5" title={`${l.name}: ${STATUS_LABELS[s]}`}>
            <StatusDot status={s} /> {l.name}
            {s !== "operational" && <span className={`${STATUS_COLORS[s].text} dark:brightness-125`}>· {STATUS_LABELS[s]}</span>}
          </span>
        );
      })}
    </div>
  );
}

function ComponentRow({ c, locations }: { c: PageSummary["components"][number]; locations: PageLocation[] }) {
  return (
    <div className="px-5 py-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">{c.name}</div>
          {c.description && <div className="truncate text-xs text-slate-500">{c.description}</div>}
        </div>
        <span className={`flex shrink-0 items-center gap-1.5 text-sm font-medium ${STATUS_COLORS[c.status].text} dark:brightness-125`}>
          <StatusDot status={c.status} /> {STATUS_LABELS[c.status]}
        </span>
      </div>
      {hasLocations(c) && <LocationList c={c} locations={locations} />}
      <UptimeBars days={c.uptime} />
    </div>
  );
}

export default async function StatusPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { summary, orgId, pageId } = await loadPublic(slug);
  const [metrics, plan] = await Promise.all([publicMetrics(orgId, pageId).catch(() => []), getEntitlements(orgId)]);
  const locations = summary.locations ?? [];
  const showMap = hasFeature(plan, "locationMap") && locations.some((l) => l.lat !== null) && summary.components.some((c) => hasLocations(c));
  const now = Date.now();
  const ungrouped = summary.components.filter((c) => !c.groupId || !summary.groups.some((g) => g.id === c.groupId));
  return (
    <div className="space-y-8">
      <div className={`flex items-center gap-3 rounded-2xl px-6 py-5 text-white shadow-sm ${BANNER[summary.overall]}`}>
        <span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-50" /><span className="relative inline-flex h-3 w-3 rounded-full bg-white" /></span>
        <div className="text-lg font-semibold">{OVERALL_HEADLINE[summary.overall]}</div>
        <div className="ml-auto text-xs opacity-80">Updated {timeAgo(summary.updatedAt)}</div>
      </div>

      {summary.activeIncidents.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Active incidents</h2>
          {summary.activeIncidents.map((i) => <IncidentCard key={i.id} incident={i} slug={slug} />)}
        </section>
      )}

      {summary.activeMaintenances.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Maintenance in progress</h2>
          {summary.activeMaintenances.map((m) => <MaintenanceCard key={m.id} m={m} slug={slug} />)}
        </section>
      )}

      <section className="space-y-4">
        {ungrouped.length > 0 && (
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
            {ungrouped.map((c) => <ComponentRow key={c.id} c={c} locations={locations} />)}
          </div>
        )}
        {summary.groups.map((g) => {
          const items = summary.components.filter((c) => c.groupId === g.id);
          if (!items.length) return null;
          const worst = items.reduce((w, c) => (c.status !== "operational" ? c.status : w), "operational" as (typeof items)[number]["status"]);
          return (
            <details key={g.id} open className="group overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <summary className="flex cursor-pointer list-none items-center gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
                <span className="text-slate-400 transition group-open:rotate-90">›</span>
                <span className="flex-1 font-semibold">{g.name}</span>
                <StatusDot status={worst} />
              </summary>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">{items.map((c) => <ComponentRow key={c.id} c={c} locations={locations} />)}</div>
            </details>
          );
        })}
      </section>

      {showMap && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Locations</h2>
          <LocationMap locations={locations} status={locationRollup(locations, summary.components)} />
        </section>
      )}

      {metrics.length > 0 && <MetricsPanel metrics={metrics} now={now} />}

      {summary.upcomingMaintenances.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Scheduled maintenance</h2>
          {summary.upcomingMaintenances.map((m) => <MaintenanceCard key={m.id} m={m} slug={slug} />)}
        </section>
      )}
    </div>
  );
}
