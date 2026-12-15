import { requireSession } from "@/lib/session";
import { audienceTeams, loadComponents, loadTeams } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { AudiencePicker, InternalToggle } from "@/components/audience-picker";
import { DateRange } from "@/components/date-range";
import { newMaintenance } from "../actions";

export const metadata = { title: "Schedule maintenance" };

export default async function Page() {
  const s = await requireSession();
  const [{ groups, components }, teams] = await Promise.all([loadComponents(s), loadTeams(s)]);
  return (
    <>
      <PageHeader title="Schedule maintenance" description="Let people know ahead of time. Affected components show “Under maintenance” during the window." />
      <ActionForm action={newMaintenance} className="card max-w-3xl space-y-5 p-6">
        <div>
          <label className="label" htmlFor="title">Title</label>
          <input id="title" name="title" className="input" required placeholder="Database upgrade" />
        </div>
        <div>
          <label className="label" htmlFor="description">Details</label>
          <textarea id="description" name="description" className="input min-h-24" placeholder="We'll be upgrading our primary database. Expect brief read-only periods." />
        </div>
        <DateRange />
        <div>
          <span className="label">Affected components</span>
          <ComponentPicker groups={groups} components={components} />
        </div>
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
