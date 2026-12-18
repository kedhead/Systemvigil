/** One line in an org's audit trail. Written by the server only. */
export interface AuditEntry {
  id: string;
  at: number;
  /** null for things the system did on its own (uptime checks, scheduled maintenance). */
  actorUid: string | null;
  actorEmail: string | null;
  via: "dashboard" | "app" | "api" | "system";
  /** e.g. "incident.created", "member.removed". The first part is the area. */
  action: string;
  target?: { type: string; id?: string; name?: string } | null;
  /** Small, human-readable facts about the change (old/new role, status, counts). */
  details?: Record<string, string | number | boolean | null> | null;
}

export const AUDIT_AREAS: Record<string, string> = {
  incident: "Incidents",
  maintenance: "Maintenance",
  component: "Components",
  group: "Components",
  location: "Locations",
  monitor: "Uptime checks",
  external: "Third-party services",
  subscriber: "Subscribers",
  team: "Teams",
  integration: "Integrations",
  apikey: "API keys",
  metric: "Metrics",
  member: "Members",
  invite: "Members",
  template: "Templates",
  page: "Page settings",
  plan: "Plan",
};

export function auditArea(action: string): string {
  return AUDIT_AREAS[action.split(".")[0] ?? ""] ?? "Other";
}

const VERBS: Record<string, string> = {
  "invite.sent": "Invited",
  "invite.resent": "Re-sent invitation to",
  "invite.cancelled": "Cancelled invitation for",
  "member.role_changed": "Changed role of",
  "member.joined": "Joined:",
  "member.left": "Left:",
  "page.settings_changed": "Changed settings of",
  "page.domain_added": "Started connecting domain",
  "page.domain_live": "Domain went live:",
  "page.domain_removed": "Disconnected domain",
  "page.email_domain_added": "Started setting up email domain",
  "page.email_domain_verified": "Email domain verified:",
  "page.email_domain_removed": "Removed email domain",
  "subscriber.imported": "Imported subscribers",
  "subscriber.erased": "Erased all data for",
  "subscriber.exported": "Exported the subscriber list",
  "subscriber.mailing_address_changed": "Changed the email footer mailing address",
  "incident.update_posted": "Posted an update on",
  "component.status_changed": "Changed status of",
  "component.locations_changed": "Changed locations of",
  "metric.shown": "Showed metric",
  "metric.hidden": "Hid metric",
  "apikey.created": "Created API key",
  "apikey.revoked": "Revoked API key",
  "external.created": "Started following",
  "external.deleted": "Stopped following",
  "integration.paused": "Paused after repeated failures:",
  "integration.secret_rotated": "Rotated the signing secret for",
};

/** "incident.created" -> "Created" (with a few hand-written phrasings). */
export function auditVerb(action: string): string {
  if (VERBS[action]) return VERBS[action];
  const v = (action.split(".")[1] ?? action).replace(/_/g, " ");
  return v.charAt(0).toUpperCase() + v.slice(1);
}

const CSV_HEADER = ["time_utc", "actor", "via", "area", "action", "target_type", "target_id", "target_name", "details"];

function cell(v: unknown): string {
  const s = v == null ? "" : String(v);
  // Quote, and stop spreadsheet formula injection.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function auditToCsv(entries: AuditEntry[]): string {
  const rows = entries.map((e) =>
    [
      new Date(e.at).toISOString(),
      e.actorEmail ?? "System",
      e.via,
      auditArea(e.action),
      e.action,
      e.target?.type,
      e.target?.id,
      e.target?.name,
      e.details ? Object.entries(e.details).map(([k, v]) => `${k}=${v}`).join("; ") : "",
    ].map(cell).join(","),
  );
  return [CSV_HEADER.join(","), ...rows].join("\r\n") + "\r\n";
}
