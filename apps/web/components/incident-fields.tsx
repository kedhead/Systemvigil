import { COMPONENT_STATUSES, INCIDENT_IMPACTS, INCIDENT_STATUSES, STATUS_LABELS, type ComponentStatus, type IncidentImpact, type IncidentStatus } from "@systemvigil/core";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function IncidentStatusRadios({ value = "investigating" }: { value?: IncidentStatus }) {
  return (
    <div className="flex flex-wrap gap-2">
      {INCIDENT_STATUSES.map((st) => (
        <label key={st} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm has-[:checked]:border-indigo-500 has-[:checked]:bg-indigo-50 has-[:checked]:text-indigo-700">
          <input type="radio" name="status" value={st} defaultChecked={st === value} className="sr-only" />
          {cap(st)}
        </label>
      ))}
    </div>
  );
}

export function ImpactSelect({ value = "minor" }: { value?: IncidentImpact }) {
  return (
    <select name="impact" defaultValue={value} className="input" aria-label="Impact">
      {INCIDENT_IMPACTS.map((i) => <option key={i} value={i}>{cap(i)}</option>)}
    </select>
  );
}

export function ComponentStatusSelect({ value = "partial_outage" }: { value?: ComponentStatus }) {
  return (
    <select name="componentStatus" defaultValue={value} className="input" aria-label="Set affected components to">
      {COMPONENT_STATUSES.filter((s) => s !== "maintenance").map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
    </select>
  );
}

export function NotifyToggle({ label = "Notify subscribers and team alerts" }: { label?: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" name="notify" defaultChecked className="accent-indigo-600" /> {label}
    </label>
  );
}
