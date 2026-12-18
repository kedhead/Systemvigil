import { requireSession } from "@/lib/session";
import { loadComponents, loadLocations, loadMonitors } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { timeAgo } from "@/components/status";
import { getEntitlements, monitorsWithinPlan } from "@systemvigil/db";
import { effectiveIntervalSeconds, fmtSeconds, formatLimit } from "@systemvigil/core";
import { PlanNote } from "@/components/plan-note";
import { addMonitor, checkNow, deleteMonitor, toggleMonitor } from "./actions";

export const metadata = { title: "Uptime checks" };

const STATE = {
  up: "bg-emerald-100 text-emerald-800",
  down: "bg-rose-100 text-rose-800",
  unknown: "bg-slate-100 text-slate-600",
};

function Hidden({ id, extra }: { id: string; extra?: Record<string, string> }) {
  return (
    <>
      <input type="hidden" name="id" value={id} />
      {Object.entries(extra ?? {}).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
    </>
  );
}

export default async function Page() {
  const s = await requireSession();
  const [monitors, { components }, plan, locations, runnable] = await Promise.all([loadMonitors(s), loadComponents(s), getEntitlements(s.orgId), loadLocations(s), monitorsWithinPlan(s.orgId)]);
  const max = plan.limits.monitors;
  const full = monitors.length >= max;
  const intervals = [30, 60, 300, 900];
  const defaultInterval = Math.max(60, plan.minCheckIntervalSeconds);
  const compName = new Map(components.map((c) => [c.id, c.name]));
  return (
    <>
      <PageHeader title="Uptime checks" description="We request your URLs on a schedule. When a check fails, the linked component goes down and an incident opens automatically." />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="card overflow-hidden">
          {monitors.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">No checks yet. Add your homepage or a health endpoint.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {monitors.map((m) => (
                <li key={m.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase ${m.enabled ? STATE[m.state] : STATE.unknown}`}>{m.enabled ? m.state : "paused"}</span>
                    {m.enabled && !runnable.has(m.id) && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800" title="Over your plan's uptime check limit. The oldest checks keep running.">Paused: over plan limit</span>}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{m.name}</div>
                      <div className="truncate text-xs text-slate-500">{m.method} {m.url} · every {m.intervalSeconds}s{effectiveIntervalSeconds(plan, m.intervalSeconds) > m.intervalSeconds ? ` (runs every ${effectiveIntervalSeconds(plan, m.intervalSeconds)}s on ${plan.name})` : ""} · {compName.get(m.componentId) ?? "?"}{m.locationId ? ` in ${locations.find((l) => l.id === m.locationId)?.name ?? "a deleted location"}` : ""}</div>
                    </div>
                    <div className="text-right text-xs text-slate-500">
                      {m.lastCheckedAt ? <>Checked {timeAgo(m.lastCheckedAt)}{m.lastLatencyMs != null && <> · {m.lastLatencyMs} ms</>}</> : "Waiting for first check"}
                    </div>
                  </div>
                  {m.lastError && <p className="mt-2 rounded-md bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">{m.lastError}</p>}
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <form action={checkNow}><Hidden id={m.id} /><SubmitButton className="btn-secondary !px-2.5 !py-1 !text-xs" pendingText="Queued">Check now</SubmitButton></form>
                    <form action={toggleMonitor}><Hidden id={m.id} extra={{ enabled: String(!m.enabled) }} /><SubmitButton className="btn-secondary !px-2.5 !py-1 !text-xs">{m.enabled ? "Pause" : "Resume"}</SubmitButton></form>
                    <form action={deleteMonitor}><Hidden id={m.id} /><ConfirmButton className="btn-danger !px-2.5 !py-1 !text-xs" message="Delete this check?">Delete</ConfirmButton></form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card h-fit p-5">
          <h2 className="mb-1 font-semibold">Add HTTP check</h2>
          <p className="mb-3 text-xs text-slate-500">{monitors.length} of {formatLimit(max)} used on {plan.name}</p>
          {full ? (
            <PlanNote>You&apos;ve used all {formatLimit(max)} uptime checks on your {plan.name} plan.</PlanNote>
          ) : components.length === 0 ? (
            <p className="text-sm text-slate-500">Add a component first.</p>
          ) : (
            <ActionForm action={addMonitor} className="space-y-3" resetOnSuccess>
              <input name="name" className="input" placeholder="Name, e.g. API health" required aria-label="Name" />
              <input name="url" type="url" className="input" placeholder="https://api.example.com/health" required aria-label="URL" />
              <select name="componentId" className="input" aria-label="Component" required>
                {components.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              {locations.length > 0 && (
                <select name="locationId" className="input" aria-label="Location" defaultValue="">
                  <option value="">All locations of the component</option>
                  {locations.map((l) => <option key={l.id} value={l.id}>Only {l.name} (the component must run there)</option>)}
                </select>
              )}
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-600">Every
                  <select name="intervalSeconds" defaultValue={String(defaultInterval)} className="input mt-1">
                    {intervals.map((sec) => (
                      <option key={sec} value={sec} disabled={sec < plan.minCheckIntervalSeconds}>
                        {sec < 60 ? `${sec} seconds` : sec === 60 ? "1 minute" : fmtSeconds(sec)}{sec < plan.minCheckIntervalSeconds ? " (upgrade)" : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-600">Timeout (s)
                  <input name="timeoutSeconds" type="number" min={1} max={30} defaultValue={10} className="input mt-1" />
                </label>
              </div>
              <details className="text-sm">
                <summary className="cursor-pointer text-xs text-slate-500">Advanced</summary>
                <div className="mt-3 space-y-3">
                  <select name="method" className="input" aria-label="Method"><option>GET</option><option>HEAD</option></select>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs text-slate-600">Status from<input name="expectedStatusMin" type="number" defaultValue={200} className="input mt-1" /></label>
                    <label className="text-xs text-slate-600">Status to<input name="expectedStatusMax" type="number" defaultValue={399} className="input mt-1" /></label>
                    <label className="text-xs text-slate-600">Down after<input name="failureThreshold" type="number" min={1} max={10} defaultValue={2} className="input mt-1" /></label>
                    <label className="text-xs text-slate-600">Up after<input name="recoveryThreshold" type="number" min={1} max={10} defaultValue={2} className="input mt-1" /></label>
                  </div>
                  <input name="keyword" className="input" placeholder="Body must contain (optional)" aria-label="Keyword" />
                </div>
              </details>
              <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" name="autoIncident" defaultChecked className="accent-indigo-600" /> Open an incident automatically</label>
              <SubmitButton className="btn-primary w-full">Add check</SubmitButton>
            </ActionForm>
          )}
        </section>
      </div>
    </>
  );
}
