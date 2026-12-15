import type { AlertRule, Component, ComponentGroup } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { loadAlertRules, loadComponents } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { Chips, EVENT_LABEL, EventChips, hourLabel, ImpactChips, QuietHoursFields } from "@/components/alert-fields";
import { deleteRule, saveRule, toggleRule } from "./actions";

export const metadata = { title: "My alerts" };

function RuleForm({ rule, groups, components }: { rule?: AlertRule; groups: ComponentGroup[]; components: Component[] }) {
  return (
    <ActionForm action={saveRule} className="space-y-4" resetOnSuccess={!rule}>
      {rule && <input type="hidden" name="id" value={rule.id} />}
      <div>
        <label className="label">Rule name</label>
        <input name="name" className="input" defaultValue={rule?.name} placeholder="e.g. API outages" required />
      </div>
      <div>
        <span className="label">Components <span className="font-normal text-slate-400">(none selected = all)</span></span>
        <ComponentPicker groups={groups} components={components} selected={rule?.componentIds} />
      </div>
      <div>
        <span className="label">Incident impact</span>
        <ImpactChips selected={rule?.impacts ?? ["major", "critical"]} />
      </div>
      <div>
        <span className="label">Events</span>
        <EventChips selected={rule?.events ?? ["incident.created", "incident.resolved"]} />
      </div>
      <div>
        <span className="label">Send to</span>
        <Chips name="channels" options={["email", "push"]} selected={rule?.channels ?? ["email"]} labels={{ email: "Email", push: "Push (mobile app, coming soon)" }} />
      </div>
      <QuietHoursFields quiet={rule?.quietHours} criticalBypass={rule?.criticalBypassesQuietHours} />
      <SubmitButton>{rule ? "Save rule" : "Add rule"}</SubmitButton>
    </ActionForm>
  );
}

export default async function Page() {
  const s = await requireSession();
  const [rules, { groups, components }] = await Promise.all([loadAlertRules(s), loadComponents(s)]);
  const compName = new Map(components.map((c) => [c.id, c.name]));
  return (
    <>
      <PageHeader title="My alerts" description="Decide exactly which events reach you, where, and when. These rules are personal to you." />
      <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
        <div className="space-y-4">
          {rules.length === 0 && <div className="card p-8 text-center text-sm text-slate-500">No rules yet, so you won't get alerts.</div>}
          {rules.map((r) => (
            <section key={r.id} className={`card p-5 ${r.enabled ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{r.name}</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {r.channels.join(" + ")} for {r.impacts.join("/")} impact · {r.componentIds.length ? r.componentIds.map((id) => compName.get(id) ?? "removed").join(", ") : "all components"}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {r.events.map((e) => EVENT_LABEL[e]).join(", ")}
                    {r.quietHours.enabled && ` · quiet ${hourLabel(r.quietHours.startHour)}–${hourLabel(r.quietHours.endHour)} ${r.quietHours.tz}`}
                  </p>
                </div>
                <form action={toggleRule}><input type="hidden" name="id" value={r.id} /><input type="hidden" name="enabled" value={String(!r.enabled)} /><button className="btn-secondary !py-1 !text-xs">{r.enabled ? "Turn off" : "Turn on"}</button></form>
                <form action={deleteRule}><input type="hidden" name="id" value={r.id} /><ConfirmButton className="btn-danger !py-1 !text-xs" message="Delete this rule?">Delete</ConfirmButton></form>
              </div>
              <details className="mt-3">
                <summary className="cursor-pointer text-xs text-slate-500">Edit</summary>
                <div className="mt-4"><RuleForm rule={r} groups={groups} components={components} /></div>
              </details>
            </section>
          ))}
        </div>
        <section className="card h-fit p-5">
          <h2 className="mb-4 font-semibold">New rule</h2>
          <RuleForm groups={groups} components={components} />
        </section>
      </div>
    </>
  );
}
