import { requireSession } from "@/lib/session";
import { audienceTeams, loadComponents, loadTeams } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { ComponentStatusSelect, ImpactSelect, IncidentStatusRadios } from "@/components/incident-fields";
import { AudiencePicker, InternalToggle } from "@/components/audience-picker";
import { newIncident } from "../actions";

export const metadata = { title: "New incident" };

export default async function Page() {
  const s = await requireSession();
  const [{ groups, components }, teams] = await Promise.all([loadComponents(s), loadTeams(s)]);
  return (
    <>
      <PageHeader title="Report an incident" description="This shows up on your status page right away." />
      <ActionForm action={newIncident} className="card max-w-3xl space-y-5 p-6">
        <div>
          <label className="label" htmlFor="title">Title</label>
          <input id="title" name="title" className="input" required placeholder="Elevated error rates on the API" />
        </div>
        <div>
          <span className="label">Status</span>
          <IncidentStatusRadios />
        </div>
        <div>
          <label className="label" htmlFor="message">Message</label>
          <textarea id="message" name="message" className="input min-h-28" required placeholder="We're investigating reports of…" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <span className="label">Impact</span>
            <ImpactSelect />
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
        <InternalToggle what="incident" />
        <AudiencePicker teams={audienceTeams(teams, components)} />
        <SubmitButton pendingText="Publishing…">Publish incident</SubmitButton>
      </ActionForm>
    </>
  );
}
