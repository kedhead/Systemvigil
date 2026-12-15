"use client";
import { useEffect, useRef, useState } from "react";

export interface AudienceTeam {
  id: string;
  name: string;
  /** Component ids the team covers, or null for every component. */
  scope: string[] | null;
  enabled: boolean;
  recipients: number;
}

/**
 * The "who hears about this" block on incident and maintenance forms.
 * Teams covering the affected components are ticked automatically and follow
 * the component picker until the poster changes a tick by hand; from then on
 * the picked teams are sent as an explicit list.
 */
export function AudiencePicker({
  teams,
  fixedComponentIds,
  internal: fixedInternal,
  label = "Send notifications",
}: {
  teams: AudienceTeam[];
  /** For updates to an existing item, whose components can't change here. */
  fixedComponentIds?: string[];
  /** Known internal state (existing item). New forms read the "internal" checkbox. */
  internal?: boolean;
  label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [notify, setNotify] = useState(true);
  const [components, setComponents] = useState<string[]>(fixedComponentIds ?? []);
  const [internal, setInternal] = useState(!!fixedInternal);
  const [touched, setTouched] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const read = () => {
      const fd = new FormData(form);
      if (!fixedComponentIds) setComponents(fd.getAll("componentIds").map(String));
      if (fixedInternal === undefined) setInternal(fd.get("internal") === "on");
    };
    const onReset = () => {
      setTouched(false);
      setTimeout(read);
    };
    read();
    form.addEventListener("change", read);
    form.addEventListener("reset", onReset);
    return () => {
      form.removeEventListener("change", read);
      form.removeEventListener("reset", onReset);
    };
  }, [fixedComponentIds, fixedInternal]);

  const covers = (t: AudienceTeam) => t.enabled && (t.scope === null || components.length === 0 || t.scope.some((c) => components.includes(c)));
  const checked = (t: AudienceTeam) => (touched ? picked.has(t.id) : covers(t));
  const toggle = (t: AudienceTeam) => {
    const next = new Set(touched ? picked : teams.filter(covers).map((x) => x.id));
    if (next.has(t.id)) next.delete(t.id);
    else next.add(t.id);
    setPicked(next);
    setTouched(true);
  };

  return (
    <div ref={ref} className="rounded-xl border border-slate-200 p-4">
      <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
        <input type="checkbox" name="notify" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="accent-indigo-600" /> {label}
      </label>
      {notify && (
        <div className="mt-3 space-y-3 pl-6">
          {internal ? (
            <p className="text-xs text-amber-700">Internal only: public subscribers won&apos;t be emailed.</p>
          ) : (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" name="notifySubscribers" defaultChecked className="accent-indigo-600" /> Public subscribers who follow these components
            </label>
          )}
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">Teams</div>
            {teams.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No teams yet. Add them under Teams to route alerts to Sysadmins, Finance and so on.</p>
            ) : (
              <div className="mt-1 grid gap-1 sm:grid-cols-2">
                {teams.map((t) => (
                  <label key={t.id} className={`flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-50 ${t.enabled ? "" : "opacity-50"}`}>
                    <input type="checkbox" name="teamIds" value={t.id} checked={checked(t)} disabled={!t.enabled} onChange={() => toggle(t)} className="accent-indigo-600" />
                    <span className="min-w-0 truncate">{t.name}</span>
                    <span className="text-xs text-slate-400">{t.enabled ? `${t.recipients}` : "off"}</span>
                  </label>
                ))}
              </div>
            )}
            <input type="hidden" name="teamsMode" value={touched ? "custom" : "auto"} />
            {teams.length > 0 && (
              <p className="mt-1 text-xs text-slate-500">
                {touched
                  ? "Only the ticked teams are told, whatever their usual filters. Quiet hours still apply."
                  : "Ticked teams cover these components. Each team's impact and quiet-hours settings still apply."}
              </p>
            )}
          </div>
          <p className="text-xs text-slate-500">People&apos;s personal alert rules apply too. Nobody gets the same email twice.</p>
        </div>
      )}
    </div>
  );
}

/** Checkbox for marking a new incident or maintenance internal-only. */
export function InternalToggle({ what }: { what: string }) {
  return (
    <label className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
      <input type="checkbox" name="internal" className="mt-0.5 accent-amber-600" />
      <span>
        <span className="font-medium">Internal only.</span> Keep this {what} off the public status page and away from subscribers. Only teams and personal alerts are notified, and component statuses don&apos;t change.
      </span>
    </label>
  );
}
