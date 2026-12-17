import {
  cheapestPlanWith,
  hasFeature,
  INTEGRATION_FEATURE,
  INTEGRATION_LABELS,
  INTEGRATION_TYPES,
  URL_INTEGRATION_TYPES,
  MAX_INTEGRATION_FAILURES,
  type Component,
  type ComponentGroup,
  type Integration,
  type IntegrationType,
} from "@systemvigil/core";
import { getEntitlements, listIntegrations } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { loadComponents } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { PlanNote } from "@/components/plan-note";
import { CopyField } from "@/components/copy-field";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { EVENT_LABEL, EventChips, GroupChips, ImpactChips } from "@/components/alert-fields";
import { timeAgo } from "@/components/status";
import { connectX, removeIntegration, rotateSecret, saveIntegration, testIntegration, toggleIntegration } from "./actions";

export const metadata = { title: "Integrations" };

const FEATURE = INTEGRATION_FEATURE;

const URL_HINT: Record<IntegrationType, string> = {
  webhook: "Any https endpoint. We POST JSON, signed with a secret you'll see after saving.",
  slack: "In Slack: Apps → Incoming Webhooks → Add to a channel, then paste the https://hooks.slack.com/… URL.",
  msteams: "In Teams: the channel's ⋯ → Workflows → \"Post to a channel when a webhook request is received\", then paste the URL it gives you.",
  x: "Posts go to your X account through your own X developer app.",
};

function IntegrationForm({ integration, groups, components, allowed }: { integration?: Integration; groups: ComponentGroup[]; components: Component[]; allowed: Record<IntegrationType, boolean> }) {
  const i = integration;
  return (
    <ActionForm action={saveIntegration} className="space-y-4" resetOnSuccess={!i}>
      {i && <input type="hidden" name="id" value={i.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Send to</label>
          {i ? (
            <input className="input" value={INTEGRATION_LABELS[i.type]} disabled readOnly />
          ) : (
            <select name="type" className="input" defaultValue="slack">
              {URL_INTEGRATION_TYPES.map((t) => (
                <option key={t} value={t} disabled={!allowed[t]}>
                  {INTEGRATION_LABELS[t]}{allowed[t] ? "" : ` (${cheapestPlanWith(FEATURE[t]).name} plan)`}
                </option>
              ))}
            </select>
          )}
        </div>
        <div>
          <label className="label">Name</label>
          <input name="name" className="input" defaultValue={i?.name} placeholder="e.g. #ops-alerts, PagerDuty, Partner portal" required />
        </div>
      </div>
      {i?.type === "x" ? (
        <p className="hint">Posting as <strong>@{i.xHandle}</strong>. Only public updates are posted. To use other keys, delete this and connect again.</p>
      ) : (<>
      <div>
        <label className="label">URL</label>
        <input name="url" type="url" className="input font-mono text-xs" defaultValue={i?.url} placeholder="https://" required />
        {i ? (
          <p className="hint">{URL_HINT[i.type]}</p>
        ) : (
          <ul className="hint list-disc space-y-0.5 pl-4">
            {URL_INTEGRATION_TYPES.map((t) => <li key={t}><strong>{INTEGRATION_LABELS[t]}:</strong> {URL_HINT[t]}</li>)}
          </ul>
        )}
      </div>
      <div>
        <span className="label">What it gets</span>
        <div className="space-y-1 text-sm text-slate-700">
          <label className="flex items-start gap-2">
            <input type="radio" name="audience" value="public" defaultChecked={(i?.audience ?? "public") === "public"} className="mt-1 accent-indigo-600" />
            <span>Public updates only <span className="text-slate-500">— same as subscribers. Good for customer-facing channels and partners.</span></span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="audience" value="internal" defaultChecked={i?.audience === "internal"} className="mt-1 accent-indigo-600" />
            <span>Everything, internal-only updates too <span className="text-slate-500">— for your own team&apos;s channel.</span></span>
          </label>
        </div>
      </div>
      </>)}
      <ScopeFields groups={groups} components={components} i={i} />
      <SubmitButton>{i ? "Save" : "Add integration"}</SubmitButton>
    </ActionForm>
  );
}

function ScopeFields({ groups, components, i, defaultImpacts = ["none", "minor", "major", "critical"] }: { groups: ComponentGroup[]; components: Component[]; i?: Integration; defaultImpacts?: Integration["impacts"] }) {
  return (
    <>
      <div>
        <span className="label">Components <span className="font-normal text-slate-400">(nothing picked = all)</span></span>
        <ComponentPicker groups={groups} components={components} selected={i?.componentIds} />
      </div>
      {groups.length > 0 && (
        <div>
          <span className="label">Whole groups <span className="font-normal text-slate-400">(includes components added later)</span></span>
          <GroupChips groups={groups} selected={i?.groupIds ?? []} />
        </div>
      )}
      <div>
        <span className="label">Incident impact</span>
        <ImpactChips selected={i?.impacts ?? defaultImpacts} />
      </div>
      <div>
        <span className="label">Events</span>
        <EventChips selected={i?.events ?? ["incident.created", "incident.updated", "incident.resolved", "maintenance.scheduled", "maintenance.started", "maintenance.completed"]} />
      </div>
    </>
  );
}

const X_STEPS = [
  "Sign in at developer.x.com with the X account you want to post from and create a Project and App.",
  "In the app's User authentication settings, set App permissions to Read and write.",
  "Under Keys and tokens, copy the API Key and Secret, then generate an Access Token and Secret (after setting Read and write).",
  "Paste all four here. X bills posting to your developer account; status updates are usually only a few posts a month.",
];

function XForm({ groups, components }: { groups: ComponentGroup[]; components: Component[] }) {
  return (
    <ActionForm action={connectX} className="space-y-4" resetOnSuccess>
      <ol className="hint list-decimal space-y-0.5 pl-4">{X_STEPS.map((t) => <li key={t}>{t}</li>)}</ol>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="x-api-key">API Key</label><input id="x-api-key" name="apiKey" className="input font-mono text-xs" autoComplete="off" required /></div>
        <div><label className="label" htmlFor="x-api-secret">API Key Secret</label><input id="x-api-secret" name="apiSecret" type="password" className="input font-mono text-xs" autoComplete="off" required /></div>
        <div><label className="label" htmlFor="x-token">Access Token</label><input id="x-token" name="accessToken" className="input font-mono text-xs" autoComplete="off" required /></div>
        <div><label className="label" htmlFor="x-token-secret">Access Token Secret</label><input id="x-token-secret" name="accessSecret" type="password" className="input font-mono text-xs" autoComplete="off" required /></div>
      </div>
      <div>
        <label className="label" htmlFor="x-name">Name <span className="font-normal text-slate-400">(optional, defaults to the @handle)</span></label>
        <input id="x-name" name="name" className="input" placeholder="@acmestatus" />
      </div>
      <p className="hint">Only public updates are posted, never internal ones. Each post has the headline, as much of the message as fits, and a link to the update.</p>
      <ScopeFields groups={groups} components={components} defaultImpacts={["minor", "major", "critical"]} />
      <SubmitButton pendingText="Checking with X…">Connect X account</SubmitButton>
    </ActionForm>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function scopeText(i: Integration, components: Component[], groups: ComponentGroup[]) {
  if (!i.componentIds.length && !i.groupIds.length) return "all components";
  return [
    ...i.groupIds.map((id) => groups.find((g) => g.id === id)?.name).filter(Boolean).map((n) => `${n} (group)`),
    ...i.componentIds.map((id) => components.find((c) => c.id === id)?.name ?? "removed"),
  ].join(", ");
}

function Delivery({ i }: { i: Integration }) {
  const d = i.lastDelivery;
  if (!d) return <span className="text-slate-400">Nothing sent yet</span>;
  return d.ok ? (
    <span className="text-emerald-700">Last delivery OK{d.status ? ` (HTTP ${d.status})` : ""}, {timeAgo(d.at)}</span>
  ) : (
    <span className="text-rose-700">Last delivery failed, {timeAgo(d.at)}: {d.error ?? `HTTP ${d.status}`}</span>
  );
}

const VERIFY_SNIPPET = `// Node.js: verify a System Vigil webhook
import { createHmac, timingSafeEqual } from "node:crypto";

function verify(rawBody, header, secret) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false; // replay guard
  const expected = createHmac("sha256", secret).update(\`\${parts.t}.\${rawBody}\`).digest("hex");
  return timingSafeEqual(Buffer.from(expected), Buffer.from(parts.v1 ?? ""));
}`;

const SAMPLE_PAYLOAD = `{
  "id": "5f0c…",
  "event": "incident.created",
  "created_at": "2026-12-17T15:04:05.000Z",
  "page": { "name": "Acme", "url": "https://…/s/acme", "status": "degraded" },
  "incident": {
    "id": "…", "title": "Login errors", "status": "Investigating",
    "action": "created", "impact": "major", "message": "We're looking into it.",
    "internal": false, "url": "https://…/s/acme/incidents/…",
    "components": [{ "id": "…", "name": "API" }]
  }
}`;

export default async function Page() {
  const s = await requireSession();
  if (s.role === "member") {
    return (
      <>
        <PageHeader title="Integrations" description="Send incident and maintenance updates to Slack, Microsoft Teams, X or your own webhook." />
        <div className="card p-6 text-sm text-slate-600">Only owners and admins can see and change integrations.</div>
      </>
    );
  }
  const [all, { groups, components }, plan] = await Promise.all([listIntegrations(s.orgId), loadComponents(s), getEntitlements(s.orgId)]);
  // X keys never leave the server, not even into the page.
  const integrations = all.map(({ xCredentials: _drop, ...i }) => i as Integration);
  const allowed = Object.fromEntries(INTEGRATION_TYPES.map((t) => [t, hasFeature(plan, FEATURE[t])])) as Record<IntegrationType, boolean>;

  return (
    <>
      <PageHeader
        title="Integrations"
        description="Post incident and maintenance updates to Slack, Microsoft Teams, X or any webhook, at the same moment subscribers are emailed."
      />
      {!allowed.slack && <div className="mb-4"><PlanNote>Slack and Microsoft Teams are part of the {cheapestPlanWith("slack").name} plan. Webhooks work on every plan.</PlanNote></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_440px]">
        <div className="space-y-4">
          {integrations.length === 0 && (
            <div className="card p-8 text-center text-sm text-slate-500">
              No integrations yet. Add a Slack or Teams channel so your team sees updates where they already talk, or a webhook to feed your own tools.
            </div>
          )}
          {integrations.map((i) => {
            const locked = !allowed[i.type];
            const paused = !i.enabled && (i.failures ?? 0) >= MAX_INTEGRATION_FAILURES;
            return (
              <section key={i.id} className={`card p-5 ${i.enabled && !locked ? "" : "opacity-70"}`}>
                <div className="flex flex-wrap items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold">
                      {i.name}
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600">{INTEGRATION_LABELS[i.type]}</span>
                      {!i.enabled && <span className="ml-2 text-xs font-normal text-slate-500">{paused ? "paused after repeated failures" : "off"}</span>}
                      {locked && <span className="ml-2 text-xs font-normal text-amber-700">needs the {cheapestPlanWith(FEATURE[i.type]).name} plan</span>}
                    </h2>
                    <p className="mt-1 font-mono text-xs text-slate-500">{i.type === "x" ? `@${i.xHandle ?? "?"}` : hostOf(i.url)}</p>
                    <p className="mt-1 text-sm text-slate-600">
                      {i.audience === "internal" ? "All updates" : "Public updates"} · {scopeText(i, components, groups)}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">{i.impacts.join("/")} impact · {i.events.map((e) => EVENT_LABEL[e]).join(", ")}</p>
                    <p className="mt-1 text-xs"><Delivery i={i} /></p>
                  </div>
                  <ActionForm action={testIntegration} className="text-xs">
                    <input type="hidden" name="id" value={i.id} />
                    <SubmitButton className="btn-secondary !py-1 !text-xs" pendingText={i.type === "x" ? "Checking…" : "Sending…"}>{i.type === "x" ? "Check keys" : "Send test"}</SubmitButton>
                  </ActionForm>
                  <form action={toggleIntegration}><input type="hidden" name="id" value={i.id} /><input type="hidden" name="enabled" value={String(!i.enabled)} /><button className="btn-secondary !py-1 !text-xs" disabled={locked && !i.enabled}>{i.enabled ? "Turn off" : "Turn on"}</button></form>
                  <form action={removeIntegration}><input type="hidden" name="id" value={i.id} /><ConfirmButton className="btn-danger !py-1 !text-xs" message={`Delete ${i.name}?`}>Delete</ConfirmButton></form>
                </div>
                {i.type === "webhook" && i.secret && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-xs text-slate-500">Signing secret</summary>
                    <div className="mt-2 space-y-2">
                      <CopyField value={i.secret} label="Signing secret" />
                      <p className="hint">Check the <code>X-SystemVigil-Signature</code> header with this secret (see &ldquo;Webhook format&rdquo; below).</p>
                      <form action={rotateSecret}>
                        <input type="hidden" name="id" value={i.id} />
                        <ConfirmButton className="btn-secondary !py-1 !text-xs" message="Make a new secret? The old one stops working right away.">Rotate secret</ConfirmButton>
                      </form>
                    </div>
                  </details>
                )}
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-slate-500">Edit</summary>
                  <div className="mt-4"><IntegrationForm integration={i} groups={groups} components={components} allowed={allowed} /></div>
                </details>
              </section>
            );
          })}
          <details className="card p-5 text-sm">
            <summary className="cursor-pointer font-semibold">Webhook format</summary>
            <div className="mt-3 space-y-3 text-slate-600">
              <p>
                We send a <code>POST</code> with a JSON body and these headers: <code>X-SystemVigil-Event</code> (e.g. <code>incident.updated</code>),{" "}
                <code>X-SystemVigil-Delivery</code> (unique id, use it to skip duplicates) and <code>X-SystemVigil-Signature</code> (<code>t=&lt;unix time&gt;,v1=&lt;hex HMAC-SHA256 of &quot;t.body&quot;&gt;</code>).
              </p>
              <p>Reply with any 2xx within 5 seconds. We retry once on a timeout, 429 or 5xx, and pause the integration after {MAX_INTEGRATION_FAILURES} failures in a row.</p>
              <CopyField value={SAMPLE_PAYLOAD} label="Sample payload" multiline />
              <CopyField value={VERIFY_SNIPPET} label="Verify signature" multiline />
            </div>
          </details>
        </div>
        <div className="space-y-6">
        <section className="card h-fit p-5">
          <h2 className="mb-4 font-semibold">New integration</h2>
          <IntegrationForm groups={groups} components={components} allowed={allowed} />
        </section>
        <section className="card h-fit p-5">
          <h2 className="mb-1 font-semibold">Post to X (Twitter)</h2>
          <p className="mb-4 text-xs text-slate-500">Uses your own X developer app, so the posts come from your account.</p>
          {allowed.x ? <XForm groups={groups} components={components} /> : <PlanNote>Posting to X is part of the {cheapestPlanWith("xBroadcast").name} plan.</PlanNote>}
        </section>
        </div>
      </div>
    </>
  );
}
