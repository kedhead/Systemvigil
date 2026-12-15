import { EVENT_KINDS, INCIDENT_IMPACTS, type ComponentGroup, type EventKind, type IncidentImpact, type QuietHours } from "@systemvigil/core";
import { TzInput } from "./tz-input";

export const EVENT_LABEL: Record<string, string> = {
  "incident.created": "Incident opened",
  "incident.updated": "Incident updated",
  "incident.resolved": "Incident resolved",
  "maintenance.scheduled": "Maintenance scheduled",
  "maintenance.started": "Maintenance started",
  "maintenance.completed": "Maintenance completed",
};
export const hours = Array.from({ length: 24 }, (_, h) => h);
export const hourLabel = (h: number) => `${((h + 11) % 12) + 1}${h < 12 ? "am" : "pm"}`;

export function Chips({ name, options, selected, labels }: { name: string; options: readonly string[]; selected: string[]; labels?: Record<string, string> }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => (
        <label key={o} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50 has-[:checked]:text-indigo-700">
          <input type="checkbox" name={name} value={o} defaultChecked={selected.includes(o)} className="sr-only" />
          {labels?.[o] ?? o}
        </label>
      ))}
    </div>
  );
}

export function ImpactChips({ selected }: { selected: IncidentImpact[] }) {
  return <Chips name="impacts" options={INCIDENT_IMPACTS} selected={selected} />;
}

export function EventChips({ selected }: { selected: EventKind[] }) {
  return <Chips name="events" options={EVENT_KINDS} selected={selected} labels={EVENT_LABEL} />;
}

export function GroupChips({ groups, selected }: { groups: ComponentGroup[]; selected: string[] }) {
  if (!groups.length) return null;
  return <Chips name="groupIds" options={groups.map((g) => g.id)} selected={selected} labels={Object.fromEntries(groups.map((g) => [g.id, g.name]))} />;
}

export function QuietHoursFields({ quiet, criticalBypass }: { quiet?: QuietHours; criticalBypass?: boolean }) {
  return (
    <fieldset className="rounded-xl bg-slate-50 p-4">
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" name="quietEnabled" defaultChecked={quiet?.enabled} className="accent-indigo-600" /> Quiet hours</label>
      <div className="mt-3 grid gap-2 sm:grid-cols-3">
        <label className="text-xs text-slate-600">From<select name="quietStart" defaultValue={quiet?.startHour ?? 22} className="input mt-1">{hours.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select></label>
        <label className="text-xs text-slate-600">Until<select name="quietEnd" defaultValue={quiet?.endHour ?? 7} className="input mt-1">{hours.map((h) => <option key={h} value={h}>{hourLabel(h)}</option>)}</select></label>
        <label className="text-xs text-slate-600">Time zone<div className="mt-1"><TzInput value={quiet?.tz} /></div></label>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="criticalBypass" defaultChecked={criticalBypass ?? true} className="accent-indigo-600" /> Critical incidents still come through</label>
    </fieldset>
  );
}
