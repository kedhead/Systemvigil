import { entitlementsFor, hasFeature, type OrgPlanFields } from "./plans";
import { z } from "zod";
import type { EventKind, IncidentImpact } from "./types";

// ---------- Devices ----------

export const DEVICE_PLATFORMS = ["ios", "android"] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/** A phone with the app installed. Stored at users/{uid}/devices/{id}. */
export interface Device {
  id: string;
  /** FCM registration token. */
  token: string;
  platform: DevicePlatform;
  /** Shown in "Your phones", e.g. "Kendall's iPhone". */
  name: string;
  appVersion?: string;
  /** The person paused push on this phone without signing out. */
  enabled: boolean;
  createdAt: number;
  lastSeenAt: number;
}

export const deviceInputSchema = z.object({
  /** Stable per-install id chosen by the app. */
  deviceId: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/, "Invalid device id"),
  token: z.string().min(20).max(4096),
  platform: z.enum(DEVICE_PLATFORMS),
  name: z.string().trim().min(1).max(80).default("Phone"),
  appVersion: z.string().max(40).optional(),
  enabled: z.boolean().default(true),
});
export type DeviceInput = z.infer<typeof deviceInputSchema>;

// ---------- Message content ----------

const SHORT_HEADINGS: Record<EventKind, string> = {
  "incident.created": "New incident",
  "incident.updated": "Update",
  "incident.resolved": "Resolved",
  "maintenance.scheduled": "Maintenance scheduled",
  "maintenance.started": "Maintenance started",
  "maintenance.completed": "Maintenance done",
};

const IMPACT_WORD: Record<IncidentImpact, string> = { none: "", minor: "Minor", major: "Major", critical: "Critical" };

export interface PushContent {
  title: string;
  body: string;
  /** Strings only: FCM data payloads must be string maps. */
  data: Record<string, string>;
  /** Critical incidents break through Focus (iOS) and use high priority (Android). */
  urgent: boolean;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/**
 * Lock-screen sized text for one event. Title says what happened, body has the
 * latest message. `ref` is what the app needs to open the right screen.
 */
export function pushContent(e: {
  kind: EventKind;
  impact: IncidentImpact;
  title: string;
  message: string;
  pageName: string;
  internal?: boolean;
  affected: string[];
  ref: { orgId: string; pageId: string; refId: string };
}): PushContent {
  const isIncident = e.kind.startsWith("incident.");
  const impact = isIncident && e.kind !== "incident.resolved" ? IMPACT_WORD[e.impact] : "";
  // "Critical incident: API down", "Major update: API down", "Resolved: API down".
  const what = e.kind === "incident.created" && impact ? "incident" : impact ? SHORT_HEADINGS[e.kind].toLowerCase() : SHORT_HEADINGS[e.kind];
  const prefix = [e.internal ? "[Internal]" : "", impact, what].filter(Boolean).join(" ");
  const lead = e.message.trim() || (e.affected.length ? `Affected: ${e.affected.join(", ")}` : e.pageName);
  return {
    title: clip(`${prefix}: ${e.title}`, 110),
    body: clip(lead.replace(/\s+/g, " "), 240),
    data: {
      type: isIncident ? "incident" : "maintenance",
      kind: e.kind,
      orgId: e.ref.orgId,
      pageId: e.ref.pageId,
      id: e.ref.refId,
    },
    urgent: isIncident && e.impact === "critical" && e.kind !== "incident.resolved",
  };
}

/**
 * Plan gate for push, read from the plans table so a pricing change needs no
 * app release.
 */
export function planAllowsPush(org: OrgPlanFields | undefined | null, now = Date.now()): boolean {
  return hasFeature(entitlementsFor(org, now), "push");
}
