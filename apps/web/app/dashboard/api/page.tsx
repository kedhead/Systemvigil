import { API_RATE_LIMIT_PER_MINUTE, API_SCOPE_LABELS, hasFeature, type ApiKey } from "@systemvigil/core";
import { appUrl, getEntitlements, listApiKeys } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { PlanNote } from "@/components/plan-note";
import { CopyField } from "@/components/copy-field";
import { ConfirmButton } from "@/components/action-form";
import { fmtDateTime, timeAgo } from "@/components/status";
import { NewKeyForm } from "./new-key-form";
import { revokeKey } from "./actions";

export const metadata = { title: "API keys" };

const ENDPOINTS: Array<[string, string, string]> = [
  ["GET", "/page", "Page name, URL and overall status"],
  ["GET", "/components", "All components, with status per location"],
  ["PATCH", "/components/:id", "Set a component's status (add location_id for one location)"],
  ["GET", "/locations", "Locations components run in"],
  ["GET", "/incidents?status=open|resolved|all&limit=25", "Incidents, newest first"],
  ["POST", "/incidents", "Open an incident (notifies like the dashboard)"],
  ["GET", "/incidents/:id", "One incident with its updates"],
  ["POST", "/incidents/:id/updates", "Post an update, or resolve it"],
  ["GET", "/maintenance?status=upcoming|all&limit=25", "Scheduled maintenance"],
  ["POST", "/maintenance", "Schedule maintenance"],
  ["GET", "/maintenance/:id", "One maintenance window"],
  ["GET", "/metrics", "Metrics with latest value and averages"],
  ["POST", "/metrics/:id/points", "Send values to an API metric"],
];

function KeyRow({ k }: { k: ApiKey }) {
  return (
    <tr className={k.revokedAt ? "text-slate-400" : ""}>
      <td className="py-2 pr-3">
        <div className="font-medium">{k.name}</div>
        <div className="font-mono text-xs text-slate-500">{k.hint}</div>
      </td>
      <td className="py-2 pr-3 text-sm">{API_SCOPE_LABELS[k.scope]}</td>
      <td className="py-2 pr-3 text-xs text-slate-500">{fmtDateTime(k.createdAt)}<br />{k.createdByEmail}</td>
      <td className="py-2 pr-3 text-xs text-slate-500">{k.revokedAt ? `Revoked ${timeAgo(k.revokedAt)}` : k.lastUsedAt ? `Used ${timeAgo(k.lastUsedAt)}` : "Never used"}</td>
      <td className="py-2 text-right">
        {!k.revokedAt && (
          <form action={revokeKey}>
            <input type="hidden" name="id" value={k.id} />
            <ConfirmButton className="btn-danger !py-1 !text-xs" message={`Revoke ${k.name}? Anything using it stops working right away.`}>Revoke</ConfirmButton>
          </form>
        )}
      </td>
    </tr>
  );
}

export default async function Page() {
  const s = await requireSession();
  const title = "API keys";
  const description = "Let your own scripts and tools read your status and post incidents, updates and maintenance.";
  if (s.role === "member") {
    return (
      <>
        <PageHeader title={title} description={description} />
        <div className="card p-6 text-sm text-slate-600">Only owners and admins can manage API keys.</div>
      </>
    );
  }
  const [keys, plan] = await Promise.all([listApiKeys(s.orgId), getEntitlements(s.orgId)]);
  const allowed = hasFeature(plan, "developerApi");
  const base = appUrl("/api/v1");
  const curlRead = `curl ${base}/incidents?status=open \\\n  -H "Authorization: Bearer $SYSTEMVIGIL_KEY"`;
  const curlWrite = `curl -X POST ${base}/incidents \\\n  -H "Authorization: Bearer $SYSTEMVIGIL_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"title":"Elevated API errors","message":"We are looking into it.","impact":"minor","component_ids":["<component id>"],"component_status":"degraded"}'`;

  return (
    <>
      <PageHeader title={title} description={description} />
      {!allowed && <div className="mb-4"><PlanNote>The API isn&apos;t part of your current plan.</PlanNote></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          <section className="card overflow-x-auto p-5">
            {keys.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">No keys yet. Create one for each tool, so you can revoke them one at a time.</p>
            ) : (
              <table className="w-full text-left">
                <thead className="text-xs uppercase tracking-wide text-slate-400">
                  <tr><th className="pb-2 font-medium">Key</th><th className="pb-2 font-medium">Access</th><th className="pb-2 font-medium">Created</th><th className="pb-2 font-medium">Last used</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">{keys.map((k) => <KeyRow key={k.id} k={k} />)}</tbody>
              </table>
            )}
          </section>
          <section className="card space-y-4 p-5 text-sm text-slate-600">
            <h2 className="font-semibold text-slate-900">Using the API</h2>
            <p>
              Base URL <code className="rounded bg-slate-100 px-1">{base}</code>. Send the key as <code>Authorization: Bearer sv_…</code> (or <code>X-API-Key</code>).
              Bodies and responses are JSON with snake_case fields and ISO 8601 times; results come back as <code>{"{ \"data\": … }"}</code> and errors as{" "}
              <code>{"{ \"error\": { \"code\", \"message\" } }"}</code>. Up to {API_RATE_LIMIT_PER_MINUTE} requests a minute per key.
            </p>
            <table className="w-full text-left text-xs">
              <tbody className="divide-y divide-slate-100">
                {ENDPOINTS.map(([m, p, d]) => (
                  <tr key={m + p}>
                    <td className="py-1.5 pr-2 font-mono font-semibold text-indigo-700">{m}</td>
                    <td className="py-1.5 pr-2 font-mono">{p}</td>
                    <td className="py-1.5">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p>
              Fields for <code>POST /incidents</code>: <code>title</code>, <code>message</code>, <code>status</code> (investigating, identified, monitoring, resolved),{" "}
              <code>impact</code> (none, minor, major, critical), <code>component_ids</code>, <code>location_ids</code> (empty = everywhere), <code>component_status</code>, <code>notify</code> (default true), <code>internal</code>.
              For <code>POST /maintenance</code>: <code>title</code>, <code>description</code>, <code>component_ids</code>, <code>location_ids</code>, <code>scheduled_start</code>, <code>scheduled_end</code>, <code>auto_start_end</code>, <code>notify</code>, <code>internal</code>.
            </p>
            <CopyField value={curlRead} label="Read example" multiline />
            <CopyField value={curlWrite} label="Write example" multiline />
            <p className="text-xs text-slate-500">Changes made with a key show in the audit trail as &ldquo;API key &lsquo;name&rsquo;&rdquo;. The public, keyless status feed is still at <code>/api/v1/status/&lt;slug&gt;</code>.</p>
          </section>
        </div>
        {allowed && (
          <section className="card h-fit p-5">
            <h2 className="mb-4 font-semibold">New key</h2>
            <NewKeyForm />
          </section>
        )}
      </div>
    </>
  );
}
