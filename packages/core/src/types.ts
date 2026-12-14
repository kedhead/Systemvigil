import { z } from "zod";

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
  plan: "poc" | "free" | "starter" | "pro";
  defaultPageId: string;
  createdAt: number;
}

export interface Member {
  uid: string;
  email: string;
  role: Role;
  createdAt: number;
}

export interface Branding {
  logoUrl?: string;
  brandColor: string;
  theme: "light" | "dark" | "system";
}

export interface Page {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  customDomain?: string;
  homepageUrl?: string;
  branding: Branding;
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
  order: number;
  /** Last 90 days of rollups, keyed by date. Full history is in uptimeDays/. */
  recentUptime: Record<string, UptimeDay>;
  createdAt: number;
}

export interface IncidentUpdate {
  id: string;
  status: IncidentStatus;
  message: string;
  createdAt: number;
  createdBy?: string;
}

export interface Incident {
  id: string;
  title: string;
  status: IncidentStatus;
  impact: IncidentImpact;
  componentIds: string[];
  /** Component status applied while the incident is open. */
  componentStatus: ComponentStatus;
  autoCreatedByMonitorId?: string | null;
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
  createdAt: number;
  updatedAt: number;
  updates: IncidentUpdate[];
}

export interface Subscriber {
  id: string;
  channel: "email";
  target: string;
  /** Empty = all components. */
  componentIds: string[];
  confirmed: boolean;
  token: string;
  createdAt: number;
  confirmedAt?: number | null;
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
  nextRunAt: number;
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

/** Denormalized public view of a page: the public page is one doc read. */
export interface PageSummary {
  page: Pick<Page, "id" | "name" | "slug" | "homepageUrl" | "branding">;
  overall: ComponentStatus;
  groups: ComponentGroup[];
  components: Array<Pick<Component, "id" | "name" | "description" | "groupId" | "status" | "order"> & { uptime: UptimeDay[] }>;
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
});
