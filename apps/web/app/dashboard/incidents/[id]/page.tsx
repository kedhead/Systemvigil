import Link from "next/link";
import { notFound } from "next/navigation";
import { refs, withId } from "@systemvigil/db";
import type { Incident } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { audienceTeams, loadComponents, loadPage, loadTeams } from "@/lib/data";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ComponentStatusSelect, ImpactSelect, IncidentStatusRadios } from "@/components/incident-fields";
import { AudiencePicker } from "@/components/audience-picker";
import { RichEditor } from "@/components/rich-editor";
import { IMPACT_COLORS, fmtDateTime } from "@/components/status";
import { Timeline } from "@/components/timeline";
import { deleteIncident, postUpdate } from "../actions";

export const metadata = { title: "Incident" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await requireSession();
  const snap = await refs.incidents(s.orgId, s.pageId).doc(id).get();
  if (!snap.exists) notFound();
  const incident = withId<Incident>(snap);
  const [{ components }, teams, page] = await Promise.all([loadComponents(s), loadTeams(s), loadPage(s)]);
  const names = components.filter((c) => incident.componentIds.includes(c.id)).map((c) => c.name);
  const resolved = incident.status === "resolved";
  return (
    <>
      <Link href="/dashboard/incidents" className="text-sm text-slate-500 hover:text-slate-900">← Incidents</Link>
      <div className="mb-6 mt-2 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{incident.title}</h1>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${IMPACT_COLORS[incident.impact]}`}>{incident.impact} impact</span>
        {incident.internal && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">internal only</span>}
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${resolved ? "bg-emerald-100 text-emerald-800" : "bg-indigo-100 text-indigo-800"}`}>{incident.status}</span>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {!resolved && (
            <section className="card p-5">
              <h2 className="mb-4 font-semibold">Post an update</h2>
              <ActionForm action={postUpdate} className="space-y-4" resetOnSuccess>
                <input type="hidden" name="id" value={incident.id} />
                <IncidentStatusRadios value={incident.status} />
                <RichEditor name="body" slug={page.slug} placeholder="What's changed?" />
                <div className="grid gap-3 sm:grid-cols-2">
                  <ImpactSelect value={incident.impact} />
                  <ComponentStatusSelect value={incident.componentStatus} />
                </div>
                <AudiencePicker teams={audienceTeams(teams, components)} fixedComponentIds={incident.componentIds} internal={!!incident.internal} />
                <SubmitButton pendingText="Posting…">Post update</SubmitButton>
              </ActionForm>
            </section>
          )}
          <section className="card p-6">
            <h2 className="mb-5 font-semibold">Timeline</h2>
            <Timeline updates={incident.updates} slug={page.slug} showAudience />
          </section>
        </div>
        <aside className="card h-fit space-y-3 p-5 text-sm">
          <div><div className="text-slate-500">Started</div>{fmtDateTime(incident.createdAt)}</div>
          {incident.resolvedAt && <div><div className="text-slate-500">Resolved</div>{fmtDateTime(incident.resolvedAt)}</div>}
          <div><div className="text-slate-500">Affected</div>{names.join(", ") || "No specific components"}</div>
          {incident.autoCreatedByMonitorId && <div className="rounded-lg bg-indigo-50 px-3 py-2 text-indigo-800">Opened automatically by an uptime check. It resolves itself when the check recovers.</div>}
          <form action={deleteIncident} className="pt-2">
            <input type="hidden" name="id" value={incident.id} />
            <ConfirmButton message="Delete this incident? It disappears from your status page history.">Delete incident</ConfirmButton>
          </form>
        </aside>
      </div>
    </>
  );
}
