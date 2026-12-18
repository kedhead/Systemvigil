import { cheapestPlanWith, emptySeries, formatMetric, PLANS, type Metric, type Monitor } from "@systemvigil/core";
import { appUrl, getEntitlements, getUsage, listMetrics, metricsWithinPlan } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { loadMonitors } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { PlanNote } from "@/components/plan-note";
import { CopyField } from "@/components/copy-field";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { MetricsPanel } from "@/components/metrics-panel";
import { timeAgo } from "@/components/status";
import { removeMetric, reorderMetric, saveMetric, toggleMetric } from "./actions";

export const metadata = { title: "Metrics" };

function MetricForm({ metric, monitors }: { metric?: Metric; monitors: Monitor[] }) {
  const m = metric;
  const source = m ? (m.source.type === "api" ? "api" : `monitor:${m.source.monitorId}`) : monitors[0] ? `monitor:${monitors[0].id}` : "api";
  return (
    <ActionForm action={saveMetric} className="space-y-4" resetOnSuccess={!m}>
      {m && <input type="hidden" name="id" value={m.id} />}
      <div>
        <label className="label">Name</label>
        <input name="name" className="input" defaultValue={m?.name} placeholder="e.g. API response time, Queue depth" required />
      </div>
      <div>
        <label className="label">Data comes from</label>
        <select name="source" className="input" defaultValue={source}>
          {monitors.map((mon) => <option key={mon.id} value={`monitor:${mon.id}`}>Response time of uptime check: {mon.name}</option>)}
          <option value="api">Values I send with the API</option>
        </select>
        {m && <p className="hint">Changing this clears the chart.</p>}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Unit <span className="font-normal text-slate-400">(optional)</span></label>
          <input name="suffix" className="input" defaultValue={m?.suffix ?? "ms"} placeholder="ms, %, req/s" />
        </div>
        <div>
          <label className="label">Decimals</label>
          <select name="decimals" className="input" defaultValue={String(m?.decimals ?? 0)}>
            {[0, 1, 2, 3, 4].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="visible" defaultChecked={m?.visible ?? true} className="accent-indigo-600" />
        Show on the status page
      </label>
      <SubmitButton>{m ? "Save" : "Add metric"}</SubmitButton>
    </ActionForm>
  );
}

function sourceText(m: Metric, monitors: Monitor[]) {
  if (m.source.type === "api") return "Sent with the API";
  const id = m.source.monitorId;
  const mon = monitors.find((x) => x.id === id);
  return mon ? `Response time of ${mon.name}` : "Uptime check was deleted";
}

export default async function Page() {
  const s = await requireSession();
  const description = "Charts on your status page, like response time or error rate, so visitors can see how things are running.";
  if (s.role === "member") {
    return (
      <>
        <PageHeader title="Metrics" description={description} />
        <div className="card p-6 text-sm text-slate-600">Only owners and admins can manage metrics.</div>
      </>
    );
  }
  const [metrics, monitors, plan, usage, covered] = await Promise.all([listMetrics(s.orgId, s.pageId), loadMonitors(s), getEntitlements(s.orgId), getUsage(s.orgId), metricsWithinPlan(s.orgId)]);
  const limit = plan.limits.metrics;
  const canAdd = usage.metrics < limit;
  const now = Date.now();
  const apiMetric = metrics.find((m) => m.source.type === "api");
  const example = `curl -X POST ${appUrl("/api/v1/metrics")}/${apiMetric?.id ?? "<metric id>"}/points \\\n  -H "Authorization: Bearer $SYSTEMVIGIL_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"value": 42.5}'`;
  const upgradeTo = Object.values(PLANS).find((p) => p.limits.metrics > limit)?.name ?? cheapestPlanWith("developerApi").name;

  return (
    <>
      <PageHeader title="Metrics" description={description} />
      {!canAdd && (
        <div className="mb-4">
          <PlanNote>
            {limit === 0 ? `Metrics are part of the ${upgradeTo} plan.` : `You're using all ${limit} metrics on your plan. ${upgradeTo} has more.`}
          </PlanNote>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          {metrics.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">
              No metrics yet. The quickest start is the response time of an uptime check: pick one on the right.
            </div>
          ) : (
            <>
              {metrics.map((m, i) => (
                <section key={m.id} className={`card p-5 ${m.visible ? "" : "opacity-70"}`}>
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <h2 className="font-semibold">
                        {m.name}
                        {!m.visible && <span className="ml-2 text-xs font-normal text-slate-500">hidden</span>}
                        {!covered.has(m.id) && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800" title="Over your plan's metric limit, so it isn't shown on your status page">Over plan limit</span>}
                      </h2>
                      <p className="mt-1 text-sm text-slate-600">{sourceText(m, monitors)}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {m.lastAt ? `Latest ${formatMetric(m.lastValue, m)}, ${timeAgo(m.lastAt)}` : "No data yet"}
                        {m.source.type === "api" && <> · id <code className="rounded bg-slate-100 px-1">{m.id}</code></>}
                      </p>
                    </div>
                    <div className="flex gap-1">
                      <form action={reorderMetric}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="dir" value="up" /><button className="btn-secondary !px-2 !py-1 !text-xs" disabled={i === 0} aria-label={`Move ${m.name} up`}>↑</button></form>
                      <form action={reorderMetric}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="dir" value="down" /><button className="btn-secondary !px-2 !py-1 !text-xs" disabled={i === metrics.length - 1} aria-label={`Move ${m.name} down`}>↓</button></form>
                    </div>
                    <form action={toggleMetric}><input type="hidden" name="id" value={m.id} /><input type="hidden" name="visible" value={String(!m.visible)} /><button className="btn-secondary !py-1 !text-xs">{m.visible ? "Hide" : "Show"}</button></form>
                    <form action={removeMetric}><input type="hidden" name="id" value={m.id} /><ConfirmButton className="btn-danger !py-1 !text-xs" message={`Delete ${m.name} and its data?`}>Delete</ConfirmButton></form>
                  </div>
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs text-slate-500">Edit</summary>
                    <div className="mt-4"><MetricForm metric={m} monitors={monitors} /></div>
                  </details>
                </section>
              ))}
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Preview (hidden metrics included)</p>
                <MetricsPanel metrics={metrics.map((m) => ({ id: m.id, name: m.name, suffix: m.suffix, decimals: m.decimals, series: m.series ?? emptySeries() }))} now={now} />
              </div>
            </>
          )}
          <details className="card p-5 text-sm">
            <summary className="cursor-pointer font-semibold">Sending values with the API</summary>
            <div className="mt-3 space-y-3 text-slate-600">
              <p>
                Make a metric with &ldquo;Values I send with the API&rdquo;, then POST to <code>/api/v1/metrics/&lt;id&gt;/points</code> with a read-and-write key from{" "}
                <a href="/dashboard/api" className="text-indigo-600 hover:underline">API keys</a>. Send <code>{"{\"value\": 42.5}"}</code> for now, or{" "}
                <code>{"{\"points\": [{\"value\": 42.5, \"timestamp\": \"2026-12-17T15:04:05Z\"}]}"}</code> for up to 500 at once, up to 30 days back.
              </p>
              <p>Values are averaged into 5-minute, hourly and 6-hour buckets for the day, week and month charts.</p>
              <CopyField value={example} label="Example" multiline />
            </div>
          </details>
        </div>
        <section className="card h-fit p-5">
          <h2 className="mb-4 font-semibold">New metric</h2>
          {canAdd ? <MetricForm monitors={monitors} /> : <p className="text-sm text-slate-500">Your plan&apos;s metric limit is reached.</p>}
        </section>
      </div>
    </>
  );
}
