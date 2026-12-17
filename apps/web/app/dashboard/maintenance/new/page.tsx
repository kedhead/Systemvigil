import { requireSession } from "@/lib/session";
import Link from "next/link";
import { getTemplate, listTemplates } from "@systemvigil/db";
import { audienceTeams, loadComponents, loadLocations, loadPage, loadTeams } from "@/lib/data";
import { LocationPicker } from "@/components/location-picker";
import { RichEditor } from "@/components/rich-editor";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { AudiencePicker, InternalToggle } from "@/components/audience-picker";
import { DateRange } from "@/components/date-range";
import { newMaintenance } from "../actions";

export const metadata = { title: "Schedule maintenance" };

export default async function Page({ searchParams }: { searchParams: Promise<{ template?: string }> }) {
  const { template: templateId } = await searchParams;
  const s = await requireSession();
  const [{ groups, components }, teams, page, templates, template, locations] = await Promise.all([
    loadComponents(s), loadTeams(s), loadPage(s), listTemplates(s.orgId, "maintenance"), getTemplate(s.orgId, templateId ?? ""), loadLocations(s),
  ]);
  return (
    <>
      <PageHeader title="Schedule maintenance" description="Let people know ahead of time. Affected components show “Under maintenance” during the window." />
      {templates.length > 0 && (
        <div className="mb-4 flex max-w-3xl flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">Start from a template:</span>
          {templates.map((t) => (
            <Link key={t.id} href={`/dashboard/maintenance/new?template=${t.id}`} className={`rounded-full border px-3 py-1 ${t.id === template?.id ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 hover:border-slate-300"}`}>{t.name}</Link>
          ))}
          {template && <Link href="/dashboard/maintenance/new" className="text-xs text-slate-400 hover:text-slate-700">Clear</Link>}
        </div>
      )}
      <ActionForm key={template?.id ?? "blank"} action={newMaintenance} className="card max-w-3xl space-y-5 p-6">
        <div>
          <label className="label" htmlFor="title">Title</label>
          <input id="title" name="title" className="input" required defaultValue={template?.title} placeholder="Database upgrade" />
        </div>
        <div>
          <span className="label">Details</span>
          <RichEditor name="body" slug={page.slug} initial={template?.body} placeholder="We'll be upgrading our primary database. Expect brief read-only periods." />
        </div>
        <DateRange />
        <div>
          <span className="label">Affected components</span>
          <ComponentPicker groups={groups} components={components} />
        </div>
        <LocationPicker locations={locations} />
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="autoStartEnd" defaultChecked className="accent-indigo-600" /> Start and end automatically at the scheduled times
        </label>
        <InternalToggle what="maintenance" />
        <AudiencePicker teams={audienceTeams(teams, components)} label="Notify now, and again when it starts and ends" />
        <SubmitButton pendingText="Scheduling…">Schedule maintenance</SubmitButton>
      </ActionForm>
    </>
  );
}
