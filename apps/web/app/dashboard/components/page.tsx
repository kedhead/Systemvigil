import Link from "next/link";
import { COMPONENT_STATUSES, STATUS_LABELS, scopeMatches, teamComponentIds, type Component, type ComponentGroup } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { loadComponents, loadSubscribers, loadTeams } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit";
import { StatusDot } from "@/components/status";
import { createListForComponent } from "../teams/actions";
import { addComponent, addGroup, deleteComponent, deleteGroup, move, setComponentStatus, updateComponent } from "./actions";

export const metadata = { title: "Components" };

function MoveButtons({ id, kind }: { id: string; kind: "component" | "group" }) {
  return (
    <div className="flex">
      {(["up", "down"] as const).map((dir) => (
        <form key={dir} action={move}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="kind" value={kind} />
          <input type="hidden" name="dir" value={dir} />
          <button className="rounded px-1.5 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={`Move ${dir}`}>{dir === "up" ? "↑" : "↓"}</button>
        </form>
      ))}
    </div>
  );
}

function GroupSelect({ groups, value }: { groups: ComponentGroup[]; value?: string | null }) {
  return (
    <select name="groupId" defaultValue={value ?? ""} className="input">
      <option value="">No group</option>
      {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </select>
  );
}

type Reach = { teams: Array<{ id: string; name: string; enabled: boolean }>; subscribers: number };

function WhoGetsNotified({ c, reach, editor }: { c: Component; reach: Reach; editor: boolean }) {
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-5 text-xs text-slate-500">
      <span>Notifies:</span>
      <span>{reach.subscribers} subscriber{reach.subscribers === 1 ? "" : "s"}</span>
      {reach.teams.map((t) => (
        <Link key={t.id} href={`/dashboard/teams?open=${t.id}#team-${t.id}`} className={`rounded-full bg-slate-100 px-2 py-0.5 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 ${t.enabled ? "" : "line-through opacity-60"}`}>
          {t.name}
        </Link>
      ))}
      {editor && (
        <form action={createListForComponent}>
          <input type="hidden" name="componentId" value={c.id} />
          <button className="text-indigo-600 hover:underline">+ Email list for {c.name}</button>
        </form>
      )}
    </div>
  );
}

function Row({ c, groups, reach, editor }: { c: Component; groups: ComponentGroup[]; reach: Reach; editor: boolean }) {
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusDot status={c.status} />
        <div className="min-w-0 flex-1">
          <div className="font-medium">{c.name}</div>
          {c.description && <div className="truncate text-xs text-slate-500">{c.description}</div>}
        </div>
        <form action={setComponentStatus}>
          <input type="hidden" name="id" value={c.id} />
          <AutoSubmitSelect name="status" defaultValue={c.status} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm" aria-label={`Status of ${c.name}`}>
            {COMPONENT_STATUSES.map((st) => <option key={st} value={st}>{STATUS_LABELS[st]}</option>)}
          </AutoSubmitSelect>
        </form>
        <MoveButtons id={c.id} kind="component" />
      </div>
      <WhoGetsNotified c={c} reach={reach} editor={editor} />
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-800">Edit</summary>
        <div className="mt-3 grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
          <ActionForm action={updateComponent} className="contents">
            <input type="hidden" name="id" value={c.id} />
            <input name="name" defaultValue={c.name} className="input" aria-label="Name" />
            <input name="description" defaultValue={c.description} className="input" placeholder="Description" aria-label="Description" />
            <GroupSelect groups={groups} value={c.groupId} />
            <div><SubmitButton>Save</SubmitButton></div>
          </ActionForm>
          <form action={deleteComponent} className="sm:col-span-2 sm:text-right">
            <input type="hidden" name="id" value={c.id} />
            <ConfirmButton message={`Delete ${c.name}? Its uptime checks are deleted too.`}>Delete component</ConfirmButton>
          </form>
        </div>
      </details>
    </li>
  );
}

export default async function Page() {
  const s = await requireSession();
  const [{ groups, components }, teams, subs] = await Promise.all([loadComponents(s), loadTeams(s), loadSubscribers(s)]);
  const groupOf = new Map(components.map((c) => [c.id, c.groupId ?? null]));
  const confirmed = subs.filter((x) => x.confirmed);
  const scopes = teams.map((t) => ({ t, ids: teamComponentIds(t, groupOf) }));
  const reachOf = (c: Component): Reach => ({
    teams: scopes.filter(({ ids }) => ids === null || ids.has(c.id)).map(({ t }) => ({ id: t.id, name: t.name, enabled: t.enabled })),
    subscribers: confirmed.filter((x) => scopeMatches(x, [c.id], groupOf)).length,
  });
  const editor = s.role !== "member";
  const ungrouped = components.filter((c) => !c.groupId || !groups.some((g) => g.id === c.groupId));
  return (
    <>
      <PageHeader title="Components" description="The parts of your service shown on your status page. Group them to keep big pages tidy." />
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-5">
          {ungrouped.length > 0 && (
            <section className="card overflow-hidden">
              <ul className="divide-y divide-slate-100">{ungrouped.map((c) => <Row key={c.id} c={c} groups={groups} reach={reachOf(c)} editor={editor} />)}</ul>
            </section>
          )}
          {groups.map((g) => {
            const items = components.filter((c) => c.groupId === g.id);
            return (
              <section key={g.id} className="card overflow-hidden">
                <header className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
                  <h2 className="flex-1 text-sm font-semibold">{g.name}</h2>
                  <MoveButtons id={g.id} kind="group" />
                  <form action={deleteGroup}>
                    <input type="hidden" name="id" value={g.id} />
                    <ConfirmButton className="text-xs text-slate-400 hover:text-rose-600" message={`Delete group ${g.name}? Its components are kept.`}>Delete</ConfirmButton>
                  </form>
                </header>
                {items.length ? (
                  <ul className="divide-y divide-slate-100">{items.map((c) => <Row key={c.id} c={c} groups={groups} reach={reachOf(c)} editor={editor} />)}</ul>
                ) : (
                  <p className="px-4 py-4 text-sm text-slate-500">No components in this group yet.</p>
                )}
              </section>
            );
          })}
          {components.length === 0 && <div className="card p-8 text-center text-sm text-slate-500">Add your first component to get started.</div>}
        </div>
        <div className="space-y-5">
          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Add component</h2>
            <ActionForm action={addComponent} className="space-y-3" resetOnSuccess>
              <input name="name" className="input" placeholder="e.g. Checkout API" required aria-label="Component name" />
              <input name="description" className="input" placeholder="Description (optional)" aria-label="Description" />
              <GroupSelect groups={groups} />
              <SubmitButton className="btn-primary w-full">Add component</SubmitButton>
            </ActionForm>
          </section>
          <section className="card p-5">
            <h2 className="mb-3 font-semibold">Add group</h2>
            <ActionForm action={addGroup} className="space-y-3" resetOnSuccess>
              <input name="name" className="input" placeholder="e.g. Core platform" required aria-label="Group name" />
              <SubmitButton className="btn-secondary w-full">Add group</SubmitButton>
            </ActionForm>
          </section>
        </div>
      </div>
    </>
  );
}
