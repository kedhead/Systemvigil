/**
 * Outbound integrations: generic webhooks, Slack, Microsoft Teams and X.
 * Pure parts only (types, matching, message formats). Sending lives in db.
 */
import { z } from "zod";
import { scopeMatches } from "./logic";
import type { Feature } from "./plans";
import { EVENT_KINDS, INCIDENT_IMPACTS, type ComponentStatus, type EventKind, type IncidentImpact } from "./types";

export const INTEGRATION_TYPES = ["webhook", "slack", "msteams", "x"] as const;
export type IntegrationType = (typeof INTEGRATION_TYPES)[number];
/** Types set up through the generic URL form (X has its own form). */
export const URL_INTEGRATION_TYPES = ["webhook", "slack", "msteams"] as const satisfies readonly IntegrationType[];

export const INTEGRATION_LABELS: Record<IntegrationType, string> = {
  webhook: "Webhook",
  slack: "Slack",
  msteams: "Microsoft Teams",
  x: "X (Twitter)",
};

/** Plan feature each integration type needs. */
export const INTEGRATION_FEATURE: Record<IntegrationType, Feature> = {
  webhook: "webhookNotifications",
  slack: "slack",
  msteams: "msTeams",
  x: "xBroadcast",
};

/** Where X posts go. Fixed: we never post anywhere a customer typed. */
export const X_POST_URL = "https://api.x.com/2/tweets";

/** The customer's own X app keys (OAuth 1.0a user context). Server-only, never sent to a browser. */
export interface XCredentials {
  apiKey: string;
  apiSecret: string;
  accessToken: string;
  accessSecret: string;
}

/**
 * public   = like a subscriber: public updates only, and only when the update is
 *            sent to subscribers (e.g. a customer-facing Slack channel or partner webhook).
 * internal = like a team: every notified update, internal-only ones too.
 */
export type IntegrationAudience = "public" | "internal";

export interface Integration {
  id: string;
  type: IntegrationType;
  name: string;
  url: string;
  /** Webhooks only: HMAC signing secret, shown once to the admin. */
  secret?: string | null;
  /** X only: the account we post as (checked when connected). */
  xHandle?: string | null;
  /** X only: the customer's keys. Never shown again after saving. */
  xCredentials?: XCredentials | null;
  audience: IntegrationAudience;
  componentIds: string[];
  groupIds: string[];
  events: EventKind[];
  impacts: IncidentImpact[];
  enabled: boolean;
  lastDelivery?: { at: number; ok: boolean; status?: number | null; error?: string | null } | null;
  /** Consecutive failures; we pause after too many so a dead URL doesn't slow every update. */
  failures?: number;
  createdAt: number;
  updatedAt: number;
}

export const MAX_INTEGRATION_FAILURES = 20;

export function integrationUrlProblem(type: IntegrationType, raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return "Enter a full URL starting with https://";
  }
  if (u.protocol !== "https:") return "The URL must start with https://";
  if (u.username || u.password) return "Leave the username and password out of the URL";
  const host = u.hostname.toLowerCase();
  if (type === "x" && raw !== X_POST_URL) return "X posts go to the X API only";
  if (type === "slack" && host !== "hooks.slack.com") return "Slack webhook URLs start with https://hooks.slack.com/";
  if (type === "msteams" && !/(\.webhook\.office\.com|\.logic\.azure\.com|\.powerplatform\.com|\.powerautomate\.com)$/.test(host)) {
    return "Use the URL from a Teams Workflows \"webhook request\" trigger (…logic.azure.com, …powerplatform.com or …webhook.office.com)";
  }
  return null;
}

export const integrationInputSchema = z
  .object({
    type: z.enum(INTEGRATION_TYPES),
    name: z.string().trim().min(1, "Give it a name").max(80),
    url: z.string().trim().max(2000),
    audience: z.enum(["public", "internal"]),
    componentIds: z.array(z.string()).max(500),
    groupIds: z.array(z.string()).max(100),
    events: z.array(z.enum(EVENT_KINDS)).min(1, "Pick at least one event"),
    impacts: z.array(z.enum(INCIDENT_IMPACTS)).min(1, "Pick at least one impact"),
  })
  .superRefine((v, ctx) => {
    const p = integrationUrlProblem(v.type, v.url);
    if (p) ctx.addIssue({ code: "custom", path: ["url"], message: p });
  });
export type IntegrationInput = z.infer<typeof integrationInputSchema>;

export function integrationMatches(
  i: Pick<Integration, "enabled" | "audience" | "events" | "impacts" | "componentIds" | "groupIds">,
  e: { kind: EventKind; impact: IncidentImpact; componentIds: string[]; internal?: boolean; toSubscribers: boolean },
  groupOf: ReadonlyMap<string, string | null | undefined>,
): boolean {
  if (!i.enabled) return false;
  if (i.audience === "public" && (e.internal || !e.toSubscribers)) return false;
  if (!i.events.includes(e.kind)) return false;
  if (e.kind.startsWith("incident.") && !i.impacts.includes(e.impact)) return false;
  return scopeMatches(i, e.componentIds, groupOf);
}

// ---------- Payloads ----------

export interface OutboundEvent {
  kind: EventKind;
  id: string;
  title: string;
  /** Status label, e.g. "Investigating" or "In progress". */
  status: string;
  impact: IncidentImpact;
  message: string;
  internal: boolean;
  url: string;
  page: { name: string; url: string; brandColor: string; overall?: ComponentStatus };
  components: Array<{ id: string; name: string }>;
  at: number;
  window?: { start: number; end: number } | null;
}

/** Stable JSON for generic webhooks. Documented in the dashboard. */
export function webhookPayload(e: OutboundEvent, deliveryId: string) {
  const [type, action] = e.kind.split(".") as ["incident" | "maintenance", string];
  return {
    id: deliveryId,
    event: e.kind,
    created_at: new Date(e.at).toISOString(),
    page: { name: e.page.name, url: e.page.url, status: e.page.overall ?? null },
    [type]: {
      id: e.id,
      title: e.title,
      status: e.status,
      action,
      ...(type === "incident" ? { impact: e.impact } : {}),
      message: e.message,
      internal: e.internal,
      url: e.url,
      components: e.components,
      ...(e.window ? { scheduled_start: new Date(e.window.start).toISOString(), scheduled_end: new Date(e.window.end).toISOString() } : {}),
    },
  };
}

const HEAD: Record<EventKind, string> = {
  "incident.created": "New incident",
  "incident.updated": "Incident update",
  "incident.resolved": "Resolved",
  "maintenance.scheduled": "Maintenance scheduled",
  "maintenance.started": "Maintenance started",
  "maintenance.completed": "Maintenance completed",
};

const EMOJI: Record<EventKind, string> = {
  "incident.created": ":rotating_light:",
  "incident.updated": ":large_orange_circle:",
  "incident.resolved": ":white_check_mark:",
  "maintenance.scheduled": ":calendar:",
  "maintenance.started": ":wrench:",
  "maintenance.completed": ":white_check_mark:",
};

const IMPACT_COLOR: Record<IncidentImpact, string> = { none: "#64748b", minor: "#ca8a04", major: "#ea580c", critical: "#dc2626" };
function accent(e: OutboundEvent): string {
  if (e.kind === "incident.resolved" || e.kind === "maintenance.completed") return "#16a34a";
  if (e.kind.startsWith("maintenance.")) return "#2563eb";
  return IMPACT_COLOR[e.impact];
}

/** Slack mrkdwn needs &, < and > escaped. */
const slackEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const truncate = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function when(e: OutboundEvent): string | null {
  if (!e.window) return null;
  const f = (ms: number) => new Date(ms).toUTCString().replace(":00 GMT", " UTC");
  return `${f(e.window.start)} to ${f(e.window.end)}`;
}

export function slackMessage(e: OutboundEvent) {
  const head = `${e.internal ? "[Internal] " : ""}${HEAD[e.kind]}: ${e.title}`;
  const facts = [
    `*Status:* ${slackEsc(e.status)}`,
    e.kind.startsWith("incident.") ? `*Impact:* ${e.impact}` : null,
    e.components.length ? `*Affected:* ${slackEsc(e.components.map((c) => c.name).join(", "))}` : null,
    when(e) ? `*When:* ${when(e)}` : null,
  ].filter(Boolean);
  return {
    text: `${head} (${e.page.name})`,
    attachments: [
      {
        color: accent(e),
        blocks: [
          { type: "section", text: { type: "mrkdwn", text: `${EMOJI[e.kind]} *<${e.url}|${slackEsc(truncate(head, 200))}>*` } },
          ...(e.message ? [{ type: "section", text: { type: "mrkdwn", text: slackEsc(truncate(e.message, 2900)) } }] : []),
          { type: "context", elements: [{ type: "mrkdwn", text: facts.join("   ") }] },
          { type: "context", elements: [{ type: "mrkdwn", text: `<${e.page.url}|${slackEsc(e.page.name)} status page>` }] },
        ],
      },
    ],
  };
}

/** Adaptive Card for a Teams Workflows "post to a channel when a webhook request is received" flow. */
export function teamsMessage(e: OutboundEvent) {
  const head = `${e.internal ? "[Internal] " : ""}${HEAD[e.kind]}: ${e.title}`;
  const facts = [
    { title: "Status", value: e.status },
    ...(e.kind.startsWith("incident.") ? [{ title: "Impact", value: e.impact }] : []),
    ...(e.components.length ? [{ title: "Affected", value: e.components.map((c) => c.name).join(", ") }] : []),
    ...(when(e) ? [{ title: "When", value: when(e)! }] : []),
  ];
  const style = e.kind === "incident.resolved" || e.kind === "maintenance.completed" ? "good" : e.kind.startsWith("maintenance.") ? "accent" : e.impact === "critical" || e.impact === "major" ? "attention" : "warning";
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          msteams: { width: "Full" },
          body: [
            { type: "Container", style, bleed: true, items: [{ type: "TextBlock", text: truncate(head, 200), weight: "Bolder", size: "Medium", wrap: true }] },
            ...(e.message ? [{ type: "TextBlock", text: truncate(e.message, 3000), wrap: true }] : []),
            { type: "FactSet", facts },
          ],
          actions: [
            { type: "Action.OpenUrl", title: "View details", url: e.url },
            { type: "Action.OpenUrl", title: `${e.page.name} status`, url: e.page.url },
          ],
        },
      },
    ],
  };
}

/**
 * X counts every URL as 23 characters and most non-Latin characters and emoji
 * as 2. We count anything outside Latin-1 as 2 to stay safely under 280.
 */
export function tweetLength(text: string): number {
  let n = 0;
  for (const part of text.split(/(https?:\/\/\S+)/)) {
    if (/^https?:\/\//.test(part)) n += 23;
    else for (const ch of part) n += ch.codePointAt(0)! <= 0xff ? 1 : 2;
  }
  return n;
}

const X_EMOJI: Record<EventKind, string> = {
  "incident.created": "🔴",
  "incident.updated": "🟠",
  "incident.resolved": "✅",
  "maintenance.scheduled": "🗓️",
  "maintenance.started": "🔧",
  "maintenance.completed": "✅",
};

/** One post: headline, as much of the message as fits, then the link. Always ≤ 280 by X's count. */
export function xPostText(e: OutboundEvent): string {
  const head = `${X_EMOJI[e.kind]} ${HEAD[e.kind]}: ${e.title}`;
  const tail = `\n\n${e.url}`;
  const budget = 280 - tweetLength(tail);
  const fit = (s: string, max: number) => {
    if (tweetLength(s) <= max) return s;
    let out = "";
    for (const ch of s) {
      if (tweetLength(`${out}${ch}…`) > max) break;
      out += ch;
    }
    return `${out.trimEnd()}…`;
  };
  const top = fit(head, budget);
  const room = budget - tweetLength(top) - 2;
  const extra = when(e) ?? e.message.replace(/\s+/g, " ").trim();
  const body = extra && room > 20 ? `\n\n${fit(extra, room)}` : "";
  return `${top}${body}${tail}`;
}

export function payloadFor(type: IntegrationType, e: OutboundEvent, deliveryId: string): unknown {
  return type === "slack" ? slackMessage(e) : type === "msteams" ? teamsMessage(e) : type === "x" ? { text: xPostText(e) } : webhookPayload(e, deliveryId);
}

export const SAMPLE_EVENT = (page: OutboundEvent["page"], now: number): OutboundEvent => ({
  kind: "incident.created",
  id: "test",
  title: "Test notification from System Vigil",
  status: "Investigating",
  impact: "minor",
  message: "This is a test. If you can read this, the integration works.",
  internal: false,
  url: page.url,
  page,
  components: [],
  at: now,
});


const xKey = z.string().trim().min(10, "Paste the full key").max(200).regex(/^[A-Za-z0-9_-]+$/, "Keys are letters, digits, - and _ only");
export const xCredentialsSchema = z.object({
  apiKey: xKey,
  apiSecret: xKey,
  accessToken: z.string().trim().min(10, "Paste the full token").max(200).regex(/^[0-9]+-[A-Za-z0-9]+$/, "Access tokens look like 12345-AbC…"),
  accessSecret: xKey,
});
