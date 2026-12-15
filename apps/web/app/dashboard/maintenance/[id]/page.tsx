import Link from "next/link";
import { notFound } from "next/navigation";
import { refs, withId } from "@systemvigil/db";
import type { Maintenance } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { loadComponents, loadPage } from "@/lib/data";
import { ConfirmButton, SubmitButton } from "@/components/action-form";
import { fmtDateTime } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { transition } from "../actions";

export const metadata = { title: "Maintenance" };
const BADGE: Record<string, string> = {
  scheduled: "bg-sky-100 text-sky-800",
  in_progress: "bg-indigo-100 text-indigo-800",
  completed: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-slate-100 text-slate-600",
};
const LABELS = { investigating: "Scheduled", identified: "Update", monitoring: "In progress", resolved: "Completed" };

function ActionButton({ id, action, children, confirm }: { id: string; action: string; children: React.ReactNode; confirm?: string }) {
  return (
    <form action={transition}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value={action} />
      {confirm ? <ConfirmButton message={confirm}>{children}</ConfirmButton> : <SubmitButton className="btn-secondary">{children}</SubmitButton>}
    </form>
  );
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const snap = await refs.maintenances(s.orgId, s.pageId).doc(id).get();
  if (!snap.exists) notFound();
  const m = withId<Maintenance>(snap);
  const [{ components }, page] = await Promise.all([loadComponents(s), loadPage(s)]);
  const names = components.filter((c) => m.componentIds.includes(c.id)).map((c) => c.name);
  return (
    <>
      <Link href="/dashboard/maintenance" className="text-sm text-slate-500 hover:text-slate-900">← Maintenance</Link>
      <div className="mb-6 mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{m.title}</h1>
        {m.internal && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">internal only</span>}
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[m.status]}`}>{m.status.replace("_", " ")}</span>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="card p-6">
          <h2 className="mb-5 font-semibold">Timeline</h2>
          <Timeline updates={m.updates} labels={LABELS} slug={page.slug} showAudience />
        </section>
        <aside className="card h-fit space-y-3 p-5 text-sm">
          <div><div className="text-slate-500">Window</div>{fmtDateTime(m.scheduledStart)} → {fmtDateTime(m.scheduledEnd)}</div>
          <div><div className="text-slate-500">Affected</div>{names.join(", ") || "No specific components"}</div>
          <div><div className="text-slate-500">Notifications</div>{m.audience === null ? "Off" : m.audience ? [m.audience.subscribers && !m.internal ? "Subscribers" : null, m.audience.teams === "auto" ? "matching teams" : `${m.audience.teams.length} picked team(s)`].filter(Boolean).join(" + ") : "Subscribers + matching teams"}</div>
          <div><div className="text-slate-500">Automation</div>{m.autoStartEnd ? "Starts and ends automatically" : "Manual"}</div>
          <div className="flex flex-wrap gap-2 pt-2">
            {m.status === "scheduled" && <ActionButton id={m.id} action="start">Start now</ActionButton>}
            {(m.status === "scheduled" || m.status === "in_progress") && <ActionButton id={m.id} action="complete">Mark completed</ActionButton>}
            {(m.status === "scheduled" || m.status === "in_progress") && <ActionButton id={m.id} action="cancel" confirm="Cancel this maintenance?">Cancel</ActionButton>}
          </div>
        </aside>
      </div>
    </>
  );
}
