import { teamComponentIds, type Component, type ComponentGroup, type Member, type Team } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { loadComponents, loadMembers, loadTeams } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { EVENT_LABEL, EventChips, GroupChips, hourLabel, ImpactChips, QuietHoursFields } from "@/components/alert-fields";
import { muteTeam, removeTeam, saveTeam, toggleTeam } from "./actions";

export const metadata = { title: "Teams" };

type MemberRow = Member & { uid: string };

function TeamForm({ team, groups, components, members }: { team?: Team; groups: ComponentGroup[]; components: Component[]; members: MemberRow[] }) {
  return (
    <ActionForm action={saveTeam} className="space-y-4" resetOnSuccess={!team}>
      {team && <input type="hidden" name="id" value={team.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Name</label>
          <input name="name" className="input" defaultValue={team?.name} placeholder="e.g. Sysadmins, Finance, Payroll list" required />
        </div>
        <div>
          <label className="label">Description <span className="font-normal text-slate-400">(optional)</span></label>
          <input name="description" className="input" defaultValue={team?.description} placeholder="Who this is for" />
        </div>
      </div>
      {members.length > 0 && (
        <div>
          <span className="label">People with a System Vigil login</span>
          <div className="grid gap-1 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
            {members.map((m) => (
              <label key={m.uid} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" name="memberUids" value={m.uid} defaultChecked={team?.memberUids.includes(m.uid)} className="accent-indigo-600" />
                <span className="truncate">{m.email}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <div>
        <label className="label">Other email addresses</label>
        <textarea name="emails" className="input min-h-20 font-mono text-xs" defaultValue={team?.emails.join("\n")} placeholder={"finance@yourcompany.com\ncontroller@yourcompany.com"} />
        <p className="hint">One per line, or paste a list or CSV. Good for distribution lists and people without a login.</p>
      </div>
      <div>
        <span className="label">Components <span className="font-normal text-slate-400">(nothing picked = all)</span></span>
        <ComponentPicker groups={groups} components={components} selected={team?.componentIds} />
      </div>
      {groups.length > 0 && (
        <div>
          <span className="label">Whole groups <span className="font-normal text-slate-400">(includes components added later)</span></span>
          <GroupChips groups={groups} selected={team?.groupIds ?? []} />
        </div>
      )}
      <div>
        <span className="label">Incident impact</span>
        <ImpactChips selected={team?.impacts ?? ["minor", "major", "critical"]} />
      </div>
      <div>
        <span className="label">Events</span>
        <EventChips selected={team?.events ?? ["incident.created", "incident.updated", "incident.resolved", "maintenance.scheduled"]} />
      </div>
      <QuietHoursFields quiet={team?.quietHours} criticalBypass={team?.criticalBypassesQuietHours} />
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="push" defaultChecked={team?.push !== false} className="accent-indigo-600" />
        Also send push alerts to members&rsquo; phones <span className="text-slate-400">(System Vigil app)</span>
      </label>
      <SubmitButton>{team ? "Save team" : "Add team"}</SubmitButton>
    </ActionForm>
  );
}

function scopeText(t: Team, components: Component[], groups: ComponentGroup[]) {
  if (!t.componentIds.length && !t.groupIds.length) return "all components";
  const names = [
    ...t.groupIds.map((id) => groups.find((g) => g.id === id)?.name).filter(Boolean).map((n) => `${n} (group)`),
    ...t.componentIds.map((id) => components.find((c) => c.id === id)?.name ?? "removed"),
  ];
  return names.join(", ");
}

export default async function Page({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { open } = await searchParams;
  const s = await requireSession();
  const [teams, { groups, components }, members] = await Promise.all([loadTeams(s), loadComponents(s), loadMembers(s)]);
  const me = members.find((m) => m.uid === s.uid);
  const editor = s.role !== "member";
  const memberEmail = new Map(members.map((m) => [m.uid, m.email]));
  const groupOf = new Map(components.map((c) => [c.id, c.groupId ?? null]));
  return (
    <>
      <PageHeader
        title="Teams"
        description="Route alerts to the right people: Sysadmins, Finance, or a mailing list for one system. Teams only get emails, they're never shown on your status page."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_440px]">
        <div className="space-y-4">
          {teams.length === 0 && (
            <div className="card p-8 text-center text-sm text-slate-500">
              No teams yet. Make one per department, or one per system (tip: the Components page has a one-click &ldquo;email list&rdquo; button).
            </div>
          )}
          {teams.map((t) => {
            const muted = me?.mutedTeamIds?.includes(t.id) ?? false;
            const onTeam = t.memberUids.includes(s.uid);
            const covered = teamComponentIds(t, groupOf);
            return (
              <section key={t.id} id={`team-${t.id}`} className={`card scroll-mt-6 p-5 ${t.enabled ? "" : "opacity-60"}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold">{t.name}{!t.enabled && <span className="ml-2 text-xs font-normal text-slate-500">off</span>}</h2>
                    {t.description && <p className="text-sm text-slate-500">{t.description}</p>}
                    <p className="mt-1 text-sm text-slate-600">
                      {t.memberUids.length + t.emails.length} recipient{t.memberUids.length + t.emails.length === 1 ? "" : "s"} · {scopeText(t, components, groups)}
                      {covered && covered.size === 0 ? " (nothing matches yet)" : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {t.impacts.join("/")} impact · {t.events.map((e) => EVENT_LABEL[e]).join(", ")}
                      {t.quietHours.enabled && ` · quiet ${hourLabel(t.quietHours.startHour)}–${hourLabel(t.quietHours.endHour)} ${t.quietHours.tz}`}
                      {t.push === false ? " · email only" : " · email + push"}
                    </p>
                    {(t.memberUids.length > 0 || t.emails.length > 0) && (
                      <p className="mt-2 text-xs text-slate-500">
                        {[...t.memberUids.map((u) => memberEmail.get(u) ?? "former member"), ...t.emails].join(", ")}
                      </p>
                    )}
                  </div>
                  {onTeam && (
                    <form action={muteTeam}>
                      <input type="hidden" name="id" value={t.id} />
                      <input type="hidden" name="muted" value={String(!muted)} />
                      <button className="btn-secondary !py-1 !text-xs">{muted ? "Unmute for me" : "Mute for me"}</button>
                    </form>
                  )}
                  {editor && (
                    <>
                      <form action={toggleTeam}><input type="hidden" name="id" value={t.id} /><input type="hidden" name="enabled" value={String(!t.enabled)} /><button className="btn-secondary !py-1 !text-xs">{t.enabled ? "Turn off" : "Turn on"}</button></form>
                      <form action={removeTeam}><input type="hidden" name="id" value={t.id} /><ConfirmButton className="btn-danger !py-1 !text-xs" message={`Delete ${t.name}?`}>Delete</ConfirmButton></form>
                    </>
                  )}
                </div>
                {editor && (
                  <details className="mt-3" open={open === t.id}>
                    <summary className="cursor-pointer text-xs text-slate-500">Edit</summary>
                    <div className="mt-4"><TeamForm team={t} groups={groups} components={components} members={members} /></div>
                  </details>
                )}
              </section>
            );
          })}
        </div>
        {editor ? (
          <section className="card h-fit p-5">
            <h2 className="mb-4 font-semibold">New team</h2>
            <TeamForm groups={groups} components={components} members={members} />
          </section>
        ) : (
          <section className="card h-fit p-5 text-sm text-slate-600">Ask an owner or admin to add or change teams. You can mute teams you&apos;re on.</section>
        )}
      </div>
    </>
  );
}
