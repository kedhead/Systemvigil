import Link from "next/link";
import { COMPONENT_STATUSES, STATUS_LABELS, hasLocations, scopeMatches, statusByLocation, teamComponentIds, type Component, type ComponentGroup, type PageLocation } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { loadComponents, loadLocations, loadSubscribers, loadTeams } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { AutoSubmitSelect } from "@/components/auto-submit";
import { StatusDot } from "@/components/status";
import { createListForComponent } from "../teams/actions";
import { addComponent, addGroup, deleteComponent, deleteGroup, move, setComponentStatus, setLocations, updateComponent } from "./actions";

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

function StatusSelect({ c, locationId, label, value, small }: { c: Component; locationId?: string; label: string; value: Component["status"]; small?: boolean }) {
  return (
    <form action={setComponentStatus}>
      <input type="hidden" name="id" value={c.id} />
      {locationId && <input type="hidden" name="locationId" value={locationId} />}
      <AutoSubmitSelect name="status" defaultValue={value} className={`rounded-lg border border-slate-300 bg-white ${small ? "px-1.5 py-1 text-xs" : "px-2 py-1.5 text-sm"}`} aria-label={label}>
        {COMPONENT_STATUSES.map((st) => <option key={st} value={st}>{STATUS_LABELS[st]}</option>)}
      </AutoSubmitSelect>
    </form>
  );
}

function LocationStatuses({ c, locations }: { c: Component; locations: PageLocation[] }) {
  const byLoc = statusByLocation(c);
  return (
    <div className="mt-2 flex flex-wrap gap-2 pl-5">
      {(c.locationIds ?? []).map((id) => {
        const l = locations.find((x) => x.id === id);
        if (!l) return null;
        return (
          <div key={id} className="flex items-center gap-1.5 rounded-lg bg-slate-50 py-1 pl-2.5 pr-1 text-xs">
            <StatusDot status={byLoc[id]!} />
            <span className="font-medium text-slate-700">{l.name}</span>
            <StatusSelect c={c} locationId={id} label={`Status of ${c.name} in ${l.name}`} value={byLoc[id]!} small />
          </div>
        );
      })}
    </div>
  );
}

function Row({ c, groups, reach, editor, locations }: { c: Component; groups: ComponentGroup[]; reach: Reach; editor: boolean; locations: PageLocation[] }) {
  const located = hasLocations(c);
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <StatusDot status={c.status} />
        <div className="min-w-0 flex-1">
          <div className="font-medium">{c.name}</div>
          {c.description && <div className="truncate text-xs text-slate-500">{c.description}</div>}
        </div>
        {located && <span className="text-xs text-slate-400">all locations:</span>}
        <StatusSelect c={c} label={located ? `Status of ${c.name} in every location` : `Status of ${c.name}`} value={c.status} />
        <MoveButtons id={c.id} kind="component" />
      </div>
      {located && <LocationStatuses c={c} locations={locations} />}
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
          {locations.length > 0 && (
            <ActionForm action={setLocations} className="sm:col-span-3">
              <input type="hidden" name="id" value={c.id} />
              <span className="label">Runs in <span className="font-normal text-slate-400">(none = one global component)</span></span>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {locations.map((l) => (
                  <label key={l.id} className="flex items-center gap-1.5 text-sm text-slate-700">
                    <input type="checkbox" name="locationIds" value={l.id} defaultChecked={c.locationIds?.includes(l.id)} className="accent-indigo-600" />
                    {l.name}
                  </label>
                ))}
              </div>
              <div className="mt-2"><SubmitButton className="btn-secondary">Save locations</SubmitButton></div>
            </ActionForm>
          )}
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
  const [{ groups, components }, teams, subs, locations] = await Promise.all([loadComponents(s), loadTeams(s), loadSubscribers(s), loadLocations(s)]);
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
              <ul className="divide-y divide-slate-100">{ungrouped.map((c) => <Row key={c.id} c={c} groups={groups} reach={reachOf(c)} editor={editor} locations={locations} />)}</ul>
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
                  <ul className="divide-y divide-slate-100">{items.map((c) => <Row key={c.id} c={c} groups={groups} reach={reachOf(c)} editor={editor} locations={locations} />)}</ul>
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
          <section className="card p-5 text-sm text-slate-600">
            <h2 className="mb-1 font-semibold text-slate-900">Locations</h2>
            <p>{locations.length ? `${locations.length} location${locations.length === 1 ? "" : "s"}: ${locations.map((l) => l.name).join(", ")}.` : "Run a component in several regions or offices, each with its own status."}</p>
            <Link href="/dashboard/locations" className="mt-2 inline-block text-indigo-600 hover:underline">Manage locations →</Link>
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
