import Link from "next/link";
import { refs, withId } from "@systemvigil/db";
import type { Incident, Maintenance } from "@systemvigil/core";
import { loadPublic } from "@/lib/public";
import { fmtDateTime } from "@/components/status";

export const revalidate = 60;

export default async function History({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { orgId, pageId } = await loadPublic(slug);
  const since = Date.now() - 90 * 86_400_000;
  const [inc, maint] = await Promise.all([
    refs.incidents(orgId, pageId).where("createdAt", ">=", since).orderBy("createdAt", "desc").limit(100).get(),
    refs.maintenances(orgId, pageId).where("scheduledStart", ">=", since).orderBy("scheduledStart", "desc").limit(100).get(),
  ]);
  type Item = { kind: "incident" | "maintenance"; id: string; title: string; at: number; status: string; detail: string };
  const items: Item[] = [
    ...inc.docs.map((d) => withId<Incident>(d)).filter((i) => !i.internal).map((i) => ({ kind: "incident" as const, id: i.id, title: i.title, at: i.createdAt, status: i.status, detail: `${i.impact} impact` })),
    ...maint.docs.map((d) => withId<Maintenance>(d)).filter((m) => m.status !== "cancelled" && !m.internal).map((m) => ({ kind: "maintenance" as const, id: m.id, title: m.title, at: m.scheduledStart, status: m.status.replace("_", " "), detail: "maintenance" })),
  ].sort((a, b) => b.at - a.at);
  const byMonth = new Map<string, Item[]>();
  for (const it of items) {
    const k = new Date(it.at).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    byMonth.set(k, [...(byMonth.get(k) ?? []), it]);
  }
  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">Incident history</h1>
      {items.length === 0 && <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">No incidents in the last 90 days.</p>}
      <div className="space-y-8">
        {[...byMonth].map(([month, list]) => (
          <section key={month}>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{month}</h2>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {list.map((it) => (
                <li key={it.id}>
                  <Link href={`/s/${slug}/${it.kind === "incident" ? "incidents" : "maintenance"}/${it.id}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <span className={`h-2 w-2 rounded-full ${it.kind === "maintenance" ? "bg-sky-500" : it.status === "resolved" ? "bg-emerald-500" : "bg-orange-500"}`} />
                    <span className="flex-1 font-medium">{it.title}</span>
                    <span className="text-xs text-slate-500">{it.detail} · {it.status} · {fmtDateTime(it.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
