import type { AlertRule, Component, ComponentGroup, Device, Member } from "@systemvigil/core";
import { listDevices, refs } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { loadAlertRules, loadComponents } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { Chips, EVENT_LABEL, EventChips, hourLabel, ImpactChips, QuietHoursFields } from "@/components/alert-fields";
import { deleteRule, forgetDevice, pauseDevice, saveRule, toggleRule, toggleTeamPush } from "./actions";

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
        <Chips name="channels" options={["email", "push"]} selected={rule?.channels ?? ["email"]} labels={{ email: "Email", push: "Push (System Vigil app)" }} />
      </div>
      <QuietHoursFields quiet={rule?.quietHours} criticalBypass={rule?.criticalBypassesQuietHours} />
      <SubmitButton>{rule ? "Save rule" : "Add rule"}</SubmitButton>
    </ActionForm>
  );
}

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 2) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

function Phones({ devices, teamPush }: { devices: Device[]; teamPush: boolean }) {
  return (
    <section className="card h-fit p-5">
      <h2 className="font-semibold">Your phones</h2>
      <p className="mt-1 text-sm text-slate-500">Sign in to the System Vigil app on iPhone or Android and it shows up here.</p>
      <ul className="mt-3 divide-y divide-slate-100">
        {devices.length === 0 && <li className="py-2 text-sm text-slate-500">No phones yet.</li>}
        {devices.map((d) => (
          <li key={d.id} className={`flex items-center gap-2 py-2 ${d.enabled ? "" : "opacity-60"}`}>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{d.name}</p>
              <p className="text-xs text-slate-500">{d.platform === "ios" ? "iOS" : "Android"} · seen {ago(d.lastSeenAt)}{d.enabled ? "" : " · paused"}</p>
            </div>
            <form action={pauseDevice}><input type="hidden" name="id" value={d.id} /><input type="hidden" name="enabled" value={String(!d.enabled)} /><button className="btn-secondary !py-1 !text-xs">{d.enabled ? "Pause" : "Resume"}</button></form>
            <form action={forgetDevice}><input type="hidden" name="id" value={d.id} /><ConfirmButton className="btn-danger !py-1 !text-xs" message={`Stop sending push to ${d.name}?`}>Remove</ConfirmButton></form>
          </li>
        ))}
      </ul>
      <form action={toggleTeamPush} className="mt-3 flex items-center gap-3 border-t border-slate-100 pt-3">
        <input type="hidden" name="on" value={String(!teamPush)} />
        <p className="flex-1 text-sm text-slate-700">Team alerts on my phones: <strong>{teamPush ? "on" : "off"}</strong></p>
        <button className="btn-secondary !py-1 !text-xs">{teamPush ? "Turn off" : "Turn on"}</button>
      </form>
    </section>
  );
}

export default async function Page() {
  const s = await requireSession();
  const [rules, { groups, components }, devices, me] = await Promise.all([
    loadAlertRules(s),
    loadComponents(s),
    listDevices(s.uid),
    refs.members(s.orgId).doc(s.uid).get().then((d) => d.data() as Member | undefined),
  ]);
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
        <div className="space-y-6">
          <Phones devices={devices} teamPush={me?.teamPush !== false} />
          <section className="card h-fit p-5">
            <h2 className="mb-4 font-semibold">New rule</h2>
            <RuleForm groups={groups} components={components} />
          </section>
        </div>
      </div>
    </>
  );
}
