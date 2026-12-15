import Link from "next/link";
import { notFound } from "next/navigation";
import { refs, withId } from "@systemvigil/db";
import type { Maintenance } from "@systemvigil/core";
import { loadPublic } from "@/lib/public";
import { Timeline } from "@/components/timeline";
import { fmtDateTime } from "@/components/status";

export const revalidate = 15;
const LABELS = { investigating: "Scheduled", identified: "Update", monitoring: "In progress", resolved: "Completed" };

export default async function MaintenancePage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const { orgId, pageId, summary } = await loadPublic(slug);
  const snap = await refs.maintenances(orgId, pageId).doc(id).get();
  if (!snap.exists) notFound();
  const m = withId<Maintenance>(snap);
  if (m.internal) notFound();
  const names = summary.components.filter((c) => m.componentIds.includes(c.id)).map((c) => c.name);
  return (
    <article>
      <Link href={`/s/${slug}`} className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white">← Current status</Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{m.title}</h1>
      <p className="mt-1 text-sm text-slate-500">
        {m.status.replace("_", " ")} · {fmtDateTime(m.scheduledStart)} → {fmtDateTime(m.scheduledEnd)}{names.length ? ` · affects ${names.join(", ")}` : ""}
      </p>
      <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 dark:[&_p]:text-slate-300">
        <Timeline updates={m.updates} labels={LABELS} slug={slug} />
      </div>
    </article>
  );
}
