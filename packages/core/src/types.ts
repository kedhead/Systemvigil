import { z } from "zod";
import type { Attachment, RichDoc } from "./rich";
import type { PlanId, StoredPlan } from "./plans";

// ---------- Enums ----------

export const COMPONENT_STATUSES = [
  "operational",
  "degraded",
  "partial_outage",
  "major_outage",
  "maintenance",
] as const;
export type ComponentStatus = (typeof COMPONENT_STATUSES)[number];

export const STATUS_LABELS: Record<ComponentStatus, string> = {
  operational: "Operational",
  degraded: "Degraded performance",
  partial_outage: "Partial outage",
  major_outage: "Major outage",
  maintenance: "Under maintenance",
};

/** Higher = worse. Used to compute the overall page status. */
export const STATUS_SEVERITY: Record<ComponentStatus, number> = {
  operational: 0,
  maintenance: 1,
  degraded: 2,
  partial_outage: 3,
  major_outage: 4,
};

export const INCIDENT_STATUSES = ["investigating", "identified", "monitoring", "resolved"] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_IMPACTS = ["none", "minor", "major", "critical"] as const;
export type IncidentImpact = (typeof INCIDENT_IMPACTS)[number];

export const MAINTENANCE_STATUSES = ["scheduled", "in_progress", "completed", "cancelled"] as const;
export type MaintenanceStatus = (typeof MAINTENANCE_STATUSES)[number];

export const ROLES = ["owner", "admin", "member"] as const;
export type Role = (typeof ROLES)[number];

/** Events that can trigger notifications. */
export const EVENT_KINDS = [
  "incident.created",
  "incident.updated",
  "incident.resolved",
  "maintenance.scheduled",
  "maintenance.started",
  "maintenance.completed",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const ALERT_CHANNELS = ["email", "push"] as const;
export type AlertChannel = (typeof ALERT_CHANNELS)[number];

// ---------- Documents ----------

export interface Org {
  id: string;
  name: string;
  /** What the org pays for. "poc" = made before plans existed (unlimited). */
  plan: StoredPlan;
  /** Free trial of a higher plan; ends at trialEndsAt. */
  trialPlan?: PlanId | null;
  trialEndsAt?: number | null;
  /** Stripe billing, set by the webhook. */
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  /** Last subscription that reached a final state, so a late event can't revive it. */
  endedSubscriptionId?: string | null;
  subscriptionStatus?: string | null;
  billingInterval?: "month" | "year" | null;
  cancelAtPeriodEnd?: boolean;
  currentPeriodEnd?: number | null;
  /** Postal address shown in subscriber email footers (CAN-SPAM). */
  mailingAddress?: string | null;
  /** Single sign-on (see sso.ts). */
  sso?: import("./sso").OrgSso | null;
  defaultPageId: string;
  createdAt: number;
}

export interface Member {
  uid: string;
  email: string;
  role: Role;
  /** Teams this member has muted for themselves without leaving them. */
  mutedTeamIds?: string[];
  /** Push for team alerts on this member's phones. Absent = on. Personal rules pick their own channels. */
  teamPush?: boolean;
  createdAt: number;
}

export interface Branding {
  logoUrl?: string;
  brandColor: string;
  theme: "light" | "dark" | "system";
  /** White-label: hide "Powered by System Vigil" (Pro+). */
  hidePoweredBy?: boolean;
  /** Custom CSS for the public page (Pro+), checked by cssProblem(). */
  customCss?: string | null;
  /** Custom HTML above and below the page (Business), sanitized (see db custom-html.ts). */
  customHeaderHtml?: string | null;
  customFooterHtml?: string | null;
  /** Extra <meta>/<link> tags for the page head (Business). */
  customHeadTags?: string | null;
  /** Custom JavaScript (Business). Runs only on the page's own custom domain. */
  customJs?: string | null;
}

export interface Page {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  customDomain?: string | null;
  /** Custom domain setup and status (see domains.ts). */
  domain?: import("./domains").PageDomain | null;
  /** Custom email sending domain (see domains.ts). */
  emailDomain?: import("./domains").PageEmailDomain | null;
  homepageUrl?: string;
  branding: Branding;
  /** Private page settings (see access.ts). Missing = public. */
  access?: import("./access").PageAccess | null;
  createdAt: number;
}

export interface ComponentGroup {
  id: string;
  name: string;
  order: number;
}

/** day (yyyy-mm-dd) -> rollup. The last 90 days live on the component doc. */
export interface UptimeDay {
  date: string;
  totalMinutes: number;
  degradedMinutes: number;
  partialMinutes: number;
  majorMinutes: number;
  maintenanceMinutes: number;
}

export interface Component {
  id: string;
  name: string;
  description?: string;
  groupId?: string | null;
  status: ComponentStatus;
  /** Locations (containers) this component runs in. Empty = one global component. */
  locationIds?: string[];
  /** Status per location. When locationIds is set, `status` is the worst of these. */
  locationStatus?: Record<string, ComponentStatus>;
  order: number;
  /** Last 90 days of rollups, keyed by date. Full history is in uptimeDays/. */
  recentUptime: Record<string, UptimeDay>;
  createdAt: number;
}

/** Who an update was sent to. Stored on each update for the history. */
export interface AudienceRecord {
  subscribers: boolean;
  /** "auto" = teams matched by scope and filters; otherwise the picked team ids. */
  teams: "auto" | string[];
  /** Filled in after sending: names of the teams that were actually notified. */
  notifiedTeams?: string[];
  recipientCount?: number;
  /** Text messages sent to SMS subscribers. */
  texted?: number;
}

export interface IncidentUpdate {
  id: string;
  status: IncidentStatus;
  message: string;
  createdAt: number;
  createdBy?: string;
  /** Absent when the update was posted without notifying anyone. */
  audience?: AudienceRecord | null;
  /** Rich text (editor JSON). `message` holds the plain-text version. Absent on old updates. */
  body?: RichDoc | null;
  /** Files attached to this update (inline images are listed too). */
  attachments?: Attachment[];
}

export interface Incident {
  id: string;
  title: string;
  status: IncidentStatus;
  impact: IncidentImpact;
  componentIds: string[];
  /** Component status applied while the incident is open. */
  componentStatus: ComponentStatus;
  /** Locations affected. Empty or absent = every location of the components. */
  locationIds?: string[];
  autoCreatedByMonitorId?: string | null;
  /** Internal-only: hidden from the public page and subscribers; teams only. */
  internal?: boolean;
  createdAt: number;
  updatedAt: number;
  resolvedAt?: number | null;
  /** Denormalized for the public page. */
  updates: IncidentUpdate[];
}

export interface Maintenance {
  id: string;
  title: string;
  description: string;
  status: MaintenanceStatus;
  componentIds: string[];
  scheduledStart: number;
  scheduledEnd: number;
  autoStartEnd: boolean;
  /** Locations affected. Empty or absent = every location of the components. */
  locationIds?: string[];
  /** Internal-only: hidden from the public page and subscribers; teams only. */
  internal?: boolean;
  /** Who hears about start and end. null = notifications were turned off. Absent on old docs = default. */
  audience?: Audience | null;
  createdAt: number;
  updatedAt: number;
  updates: IncidentUpdate[];
}

export interface Subscriber {
  id: string;
  channel: "email" | "sms";
  /** Email address, or E.164 phone number for sms. */
  target: string;
  /** Empty (and no groupIds) = all components. */
  componentIds: string[];
  /** Whole component groups, so new components in a group are covered too. */
  groupIds?: string[];
  confirmed: boolean;
  token: string;
  createdAt: number;
  confirmedAt?: number | null;
  /** How and when they agreed (see compliance.ts). Missing on older records. */
  consent?: import("./compliance").Consent | null;
}

export interface Monitor {
  id: string;
  orgId: string;
  pageId: string;
  componentId: string;
  name: string;
  type: "http";
  url: string;
  method: "GET" | "HEAD";
  intervalSeconds: number;
  timeoutMs: number;
  expectedStatusMin: number;
  expectedStatusMax: number;
  keyword?: string | null;
  failureThreshold: number;
  recoveryThreshold: number;
  autoIncident: boolean;
  enabled: boolean;
  /** Runtime state. */
  state: "up" | "down" | "unknown";
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  lastCheckedAt?: number | null;
  lastLatencyMs?: number | null;
  lastError?: string | null;
  openIncidentId?: string | null;
  /** Location this check watches: a failure only affects the component there. */
  locationId?: string | null;
  /** Metric fed by this check's response time, if any. */
  metricId?: string | null;
  nextRunAt: number;
  /** Set by the worker: over the plan's uptime-check limit, so not running. */
  planPaused?: boolean;
  createdAt: number;
}

export interface QuietHours {
  enabled: boolean;
  /** 0-23, local hour in tz. */
  startHour: number;
  endHour: number;
  tz: string;
}

export interface AlertRule {
  id: string;
  uid: string;
  orgId: string;
  name: string;
  /** Empty = all components. */
  componentIds: string[];
  /** Incident impacts this rule fires for. */
  impacts: IncidentImpact[];
  events: EventKind[];
  channels: AlertChannel[];
  quietHours: QuietHours;
  /** Critical incidents break through quiet hours when true. */
  criticalBypassesQuietHours: boolean;
  enabled: boolean;
  createdAt: number;
}

/**
 * A team or mailing list inside one org (Sysadmins, Finance, "Payroll system").
 * A team scoped to one component is that component's email list.
 */
export interface Team {
  id: string;
  name: string;
  description?: string;
  /** System Vigil users on the team. */
  memberUids: string[];
  /** Extra addresses with no login: distribution lists, managers, vendors. */
  emails: string[];
  /** Scope. Both empty = every component. */
  componentIds: string[];
  groupIds: string[];
  impacts: IncidentImpact[];
  events: EventKind[];
  quietHours: QuietHours;
  criticalBypassesQuietHours: boolean;
  /** Push to members' phones as well as email. Absent = on. */
  push?: boolean;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

/**
 * Saved wording. "incident" and "maintenance" start a new post; "update" fills
 * the "Post an update" box on an open incident.
 */
export const TEMPLATE_KINDS = ["incident", "update", "maintenance"] as const;
export type TemplateKind = (typeof TEMPLATE_KINDS)[number];

export interface Template {
  id: string;
  kind: TemplateKind;
  name: string;
  title: string;
  body: RichDoc;
  status?: IncidentStatus;
  impact?: IncidentImpact;
  createdAt: number;
  updatedAt: number;
}

/** Stored at orgs/{orgId}/attachments/{id}; the file lives in Cloud Storage at `path`. */
export interface AttachmentDoc extends Attachment {
  path: string;
  createdBy: string;
  createdAt: number;
  /** Set once the file is posted with an update. Public unless the item is internal. */
  ref?: { kind: "incident" | "maintenance"; id: string; internal: boolean } | null;
}

/** A place a component runs: a region, data center or office ("container" in status.io terms). */
export interface PageLocation {
  id: string;
  name: string;
  /** Optional short label under the name, e.g. "Virginia" or "eu-west-1". */
  detail?: string;
  /** For the map. Null = not on the map. */
  lat: number | null;
  lng: number | null;
  order: number;
  createdAt: number;
}

/** Denormalized public view of a page: the public page is one doc read. */
export interface PageSummary {
  page: Pick<Page, "id" | "name" | "slug" | "homepageUrl" | "branding"> & {
    /** Active custom domain, used for absolute links. */
    host?: string | null;
    /** Private page: only allowed viewers see it; no feeds, badge or public API. */
    private?: boolean;
  };
  overall: ComponentStatus;
  groups: ComponentGroup[];
  components: Array<Pick<Component, "id" | "name" | "description" | "groupId" | "status" | "order" | "locationIds" | "locationStatus"> & { uptime: UptimeDay[] }>;
  /** Absent on summaries built before locations existed. */
  locations?: PageLocation[];
  activeIncidents: Incident[];
  activeMaintenances: Maintenance[];
  upcomingMaintenances: Maintenance[];
  updatedAt: number;
}

// ---------- Input schemas (shared by web forms, API, mobile) ----------

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a hex color like #4f46e5");
export const slugSchema = z
  .string()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, "Lowercase letters, numbers and dashes only");

export const pageSettingsSchema = z.object({
  name: z.string().min(1).max(80),
  slug: slugSchema,
  homepageUrl: z.union([z.url(), z.literal("")]).optional(),
  logoUrl: z.union([z.url(), z.literal("")]).optional(),
  brandColor: hex,
  theme: z.enum(["light", "dark", "system"]),
});

export const componentInputSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(280).optional(),
  groupId: z.string().nullable().optional(),
  status: z.enum(COMPONENT_STATUSES),
});

export const incidentInputSchema = z.object({
  title: z.string().min(1).max(140),
  message: z.string().min(1).max(5000),
  status: z.enum(INCIDENT_STATUSES),
  impact: z.enum(INCIDENT_IMPACTS),
  componentIds: z.array(z.string()),
  componentStatus: z.enum(COMPONENT_STATUSES),
  notify: z.boolean(),
  internal: z.boolean().default(false),
});

export const maintenanceInputSchema = z
  .object({
    title: z.string().min(1).max(140),
    description: z.string().max(5000),
    componentIds: z.array(z.string()),
    scheduledStart: z.number(),
    scheduledEnd: z.number(),
    autoStartEnd: z.boolean(),
    notify: z.boolean(),
    internal: z.boolean().default(false),
  })
  .refine((v) => v.scheduledEnd > v.scheduledStart, { message: "End must be after start", path: ["scheduledEnd"] });

export const monitorInputSchema = z.object({
  name: z.string().min(1).max(80),
  componentId: z.string().min(1),
  url: z.url().refine((u) => /^https?:\/\//.test(u), "Must be http(s)"),
  method: z.enum(["GET", "HEAD"]),
  intervalSeconds: z.number().int().min(30).max(3600),
  timeoutMs: z.number().int().min(1000).max(30000),
  expectedStatusMin: z.number().int().min(100).max(599),
  expectedStatusMax: z.number().int().min(100).max(599),
  keyword: z.string().max(200).optional(),
  failureThreshold: z.number().int().min(1).max(10),
  recoveryThreshold: z.number().int().min(1).max(10),
  autoIncident: z.boolean(),
});

export const alertRuleInputSchema = z.object({
  name: z.string().min(1).max(80),
  componentIds: z.array(z.string()),
  impacts: z.array(z.enum(INCIDENT_IMPACTS)).min(1),
  events: z.array(z.enum(EVENT_KINDS)).min(1),
  channels: z.array(z.enum(ALERT_CHANNELS)).min(1),
  quietHours: z.object({
    enabled: z.boolean(),
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(0).max(23),
    tz: z.string().min(1),
  }),
  criticalBypassesQuietHours: z.boolean(),
  enabled: z.boolean(),
});

export const subscribeSchema = z.object({
  email: z.email(),
  componentIds: z.array(z.string()),
  groupIds: z.array(z.string()).default([]),
});

const quietHoursSchema = z.object({
  enabled: z.boolean(),
  startHour: z.number().int().min(0).max(23),
  endHour: z.number().int().min(0).max(23),
  tz: z.string().min(1),
});

export const teamInputSchema = z.object({
  name: z.string().min(1).max(80),
  description: z.string().max(280).optional(),
  memberUids: z.array(z.string()),
  emails: z.array(z.email("Each extra address must be a valid email")).max(500),
  componentIds: z.array(z.string()),
  groupIds: z.array(z.string()),
  impacts: z.array(z.enum(INCIDENT_IMPACTS)).min(1, "Pick at least one impact"),
  events: z.array(z.enum(EVENT_KINDS)).min(1, "Pick at least one event"),
  quietHours: quietHoursSchema,
  criticalBypassesQuietHours: z.boolean(),
  push: z.boolean().default(true),
});

export const audienceSchema = z.object({
  subscribers: z.boolean(),
  teams: z.union([z.literal("auto"), z.array(z.string())]),
});
export type Audience = z.infer<typeof audienceSchema>;

/**
 * Pull unique, lower-cased addresses out of pasted text or a CSV. Tokens with
 * no "@" (names, headers, other columns) are skipped; ones with "@" that
 * aren't valid are reported.
 */
export function parseEmailList(raw: string): { emails: string[]; invalid: string[] } {
  const seen = new Set<string>();
  const emails: string[] = [];
  const invalid: string[] = [];
  for (const tok of raw.split(/[\s,;]+/)) {
    const t = tok.trim().replace(/^["'<]+|["'>]+$/g, "").toLowerCase();
    if (!t.includes("@")) continue;
    if (!z.email().safeParse(t).success) {
      invalid.push(t);
      continue;
    }
    if (!seen.has(t)) {
      seen.add(t);
      emails.push(t);
    }
  }
  return { emails, invalid };
}

/** A vendor's public status page mirrored into one of your components. Top-level `externalSources`. */
export interface ExternalSource {
  id: string;
  orgId: string;
  pageId: string;
  componentId: string;
  provider: "statuspage";
  /** https://www.githubstatus.com */
  url: string;
  vendorName: string;
  /** One vendor component (or group). null = the vendor's whole page. */
  vendorComponentId: string | null;
  vendorComponentName: string | null;
  autoIncident: boolean;
  enabled: boolean;
  lastVendorStatus: ComponentStatus | null;
  lastCheckedAt: number | null;
  lastChangedAt: number | null;
  lastError: string | null;
  consecutiveErrors: number;
  openIncidentId: string | null;
  nextRunAt: number;
  createdAt: number;
}
