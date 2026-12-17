/**
 * Developer API: key format, request schemas and response shapes.
 * The wire format is snake_case JSON with ISO 8601 times, like most status APIs.
 */
import { z } from "zod";
import {
  COMPONENT_STATUSES,
  INCIDENT_IMPACTS,
  INCIDENT_STATUSES,
  type Component,
  type ComponentGroup,
  type Incident,
  type IncidentUpdate,
  type Maintenance,
  type PageLocation,
} from "./types";

export const API_SCOPES = ["read", "write"] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const API_SCOPE_LABELS: Record<ApiScope, string> = {
  read: "Read only",
  write: "Read and write",
};

export interface ApiKey {
  id: string;
  orgId: string;
  pageId: string;
  name: string;
  /** "read" can only GET. "write" can also post incidents, maintenance and component status. */
  scope: ApiScope;
  /** sha256 of the secret part, hex. The full key is shown once and never stored. */
  hash: string;
  /** First characters of the key, to tell keys apart in the dashboard. */
  hint: string;
  createdBy: string;
  createdByEmail: string;
  createdAt: number;
  lastUsedAt: number | null;
  revokedAt: number | null;
}

export const MAX_API_KEYS = 25;

/** Keys look like sv_<id>_<secret>. The id finds the key doc; the secret is checked against its hash. */
const KEY_RE = /^sv_([A-Za-z0-9]{20})_([A-Za-z0-9_-]{32,64})$/;

export function formatApiKey(id: string, secret: string): string {
  return `sv_${id}_${secret}`;
}

export function parseApiKey(raw: string | null | undefined): { id: string; secret: string } | null {
  const m = KEY_RE.exec((raw ?? "").trim());
  return m ? { id: m[1]!, secret: m[2]! } : null;
}

/** Pull the key from "Authorization: Bearer sv_…" or the "X-API-Key" header. */
export function apiKeyFromHeaders(h: { get(name: string): string | null }): string | null {
  const auth = h.get("authorization");
  if (auth) {
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    return m ? m[1]!.trim() : null;
  }
  return h.get("x-api-key")?.trim() || null;
}

export const apiKeyInputSchema = z.object({
  name: z.string().trim().min(1, "Give the key a name").max(80),
  scope: z.enum(API_SCOPES),
});

// ---------- Requests ----------

const iso = z.iso.datetime({ offset: true }).transform((s) => Date.parse(s));
const ids = z.array(z.string().min(1).max(64)).max(200);

export const apiCreateIncidentSchema = z.object({
  title: z.string().trim().min(1).max(140),
  message: z.string().trim().min(1).max(5000),
  status: z.enum(INCIDENT_STATUSES).default("investigating"),
  impact: z.enum(INCIDENT_IMPACTS).default("minor"),
  component_ids: ids.default([]),
  location_ids: ids.default([]),
  component_status: z.enum(COMPONENT_STATUSES).default("degraded"),
  notify: z.boolean().default(true),
  internal: z.boolean().default(false),
});

export const apiIncidentUpdateSchema = z.object({
  message: z.string().trim().min(1).max(5000),
  status: z.enum(INCIDENT_STATUSES),
  impact: z.enum(INCIDENT_IMPACTS).optional(),
  component_status: z.enum(COMPONENT_STATUSES).optional(),
  notify: z.boolean().default(true),
});

export const apiComponentPatchSchema = z.object({
  status: z.enum(COMPONENT_STATUSES),
  /** Set the status in one location only. */
  location_id: z.string().min(1).max(64).optional(),
});

export const apiCreateMaintenanceSchema = z
  .object({
    title: z.string().trim().min(1).max(140),
    description: z.string().trim().max(5000).default(""),
    component_ids: ids.default([]),
    location_ids: ids.default([]),
    scheduled_start: iso,
    scheduled_end: iso,
    auto_start_end: z.boolean().default(true),
    notify: z.boolean().default(true),
    internal: z.boolean().default(false),
  })
  .refine((v) => v.scheduled_end > v.scheduled_start, { message: "scheduled_end must be after scheduled_start", path: ["scheduled_end"] });

// ---------- Responses ----------

const t = (ms: number | null | undefined) => (ms ? new Date(ms).toISOString() : null);

function updateToApi(u: IncidentUpdate) {
  return { id: u.id, status: u.status, message: u.message, created_at: t(u.createdAt) };
}

export function incidentToApi(i: Incident) {
  return {
    id: i.id,
    title: i.title,
    status: i.status,
    impact: i.impact,
    component_ids: i.componentIds,
    location_ids: i.locationIds ?? [],
    component_status: i.componentStatus,
    internal: !!i.internal,
    created_at: t(i.createdAt),
    updated_at: t(i.updatedAt),
    resolved_at: t(i.resolvedAt),
    updates: [...i.updates].sort((a, b) => b.createdAt - a.createdAt).map(updateToApi),
  };
}

export function maintenanceToApi(m: Maintenance) {
  return {
    id: m.id,
    title: m.title,
    description: m.description,
    status: m.status,
    component_ids: m.componentIds,
    location_ids: m.locationIds ?? [],
    scheduled_start: t(m.scheduledStart),
    scheduled_end: t(m.scheduledEnd),
    auto_start_end: m.autoStartEnd,
    internal: !!m.internal,
    created_at: t(m.createdAt),
    updated_at: t(m.updatedAt),
    updates: [...m.updates].sort((a, b) => b.createdAt - a.createdAt).map(updateToApi),
  };
}

export function componentToApi(c: Component, groups: ComponentGroup[]) {
  return {
    id: c.id,
    name: c.name,
    description: c.description ?? "",
    status: c.status,
    group: c.groupId ? { id: c.groupId, name: groups.find((g) => g.id === c.groupId)?.name ?? null } : null,
    locations: (c.locationIds ?? []).map((id) => ({ id, status: c.locationStatus?.[id] ?? "operational" })),
  };
}

export function locationToApi(l: PageLocation) {
  return { id: l.id, name: l.name, detail: l.detail ?? "", lat: l.lat, lng: l.lng };
}

/** Sliding one-minute window. Pure, so the route can keep the state wherever it likes. */
export function rateLimit(hits: number[], now: number, limit: number, windowMs = 60_000): { ok: boolean; hits: number[]; retryAfter: number } {
  const recent = hits.filter((h) => now - h < windowMs);
  if (recent.length >= limit) return { ok: false, hits: recent, retryAfter: Math.ceil((windowMs - (now - recent[0]!)) / 1000) };
  recent.push(now);
  return { ok: true, hits: recent, retryAfter: 0 };
}

export const API_RATE_LIMIT_PER_MINUTE = 120;
