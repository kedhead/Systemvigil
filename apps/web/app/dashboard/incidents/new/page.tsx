import { requireSession } from "@/lib/session";
import Link from "next/link";
import { getTemplate, listTemplates } from "@systemvigil/db";
import { audienceTeams, loadComponents, loadLocations, loadPage, loadTeams } from "@/lib/data";
import { LocationPicker } from "@/components/location-picker";
import { RichEditor } from "@/components/rich-editor";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { ComponentStatusSelect, ImpactSelect, IncidentStatusRadios } from "@/components/incident-fields";
import { AudiencePicker, InternalToggle } from "@/components/audience-picker";
import { newIncident } from "../actions";

export const metadata = { title: "New incident" };

export default async function Page({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const { template: templateId } = await searchParams;
  const s = await requireSession();
  const [{ groups, components }, teams, page, templates, template, locations] = await Promise.all([
    loadComponents(s), loadTeams(s), loadPage(s), listTemplates(s.orgId, "incident"), getTemplate(s.orgId, templateId ?? ""), loadLocations(s),
  ]);
  return (
    <>
      <PageHeader title="Report an incident" description="This shows up on your status page right away." />
      {templates.length > 0 && (
        <div className="mb-4 flex max-w-3xl flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Start from a template:</span>
          {templates.map((t) => (
            <Link key={t.id} href={`/dashboard/incidents/new?template=${t.id}`} className={`rounded-full border px-3 py-1 ${t.id === template?.id ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 hover:border-slate-300"}`}>{t.name}</Link>
          ))}
          {template && <Link href="/dashboard/incidents/new" className="text-xs text-slate-400 hover:text-slate-700">Clear</Link>}
        </div>
      )}
      <ActionForm key={template?.id ?? "blank"} action={newIncident} className="card max-w-3xl space-y-5 p-6">
        <div>
          <label className="label" htmlFor="title">Title</label>
          <input id="title" name="title" className="input" required defaultValue={template?.title} placeholder="Elevated error rates on the API" />
        </div>
        <div>
          <span className="label">Status</span>
          <IncidentStatusRadios value={template?.status} />
        </div>
        <div>
          <span className="label">Message</span>
          <RichEditor name="body" slug={page.slug} initial={template?.body} placeholder="We're investigating reports of…" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className="label">Impact</span>
            <ImpactSelect value={template?.impact} />
            <p className="hint">Team alert rules filter on impact.</p>
          </div>
          <div>
            <span className="label">Set affected components to</span>
            <ComponentStatusSelect />
          </div>
        </div>
        <div>
          <span className="label">Affected components</span>
          <ComponentPicker groups={groups} components={components} />
        </div>
        <LocationPicker locations={locations} />
        <InternalToggle what="incident" />
        <AudiencePicker teams={audienceTeams(teams, components)} />
        <SubmitButton pendingText="Publishing…">Publish incident</SubmitButton>
      </ActionForm>
    </>
  );
}
