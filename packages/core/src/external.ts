/**
 * Third-party service monitoring: mirror a vendor's public status page into
 * one of your components. We read the Statuspage v2 JSON API
 * (`/api/v2/summary.json`), which most SaaS status pages serve.
 */
import { z } from "zod";
import type { ComponentStatus, IncidentImpact } from "./types";

export const EXTERNAL_POLL_SECONDS = 300;
export const MAX_EXTERNAL_SOURCES = 50;
/** Keep fetched summaries small: big vendors list a few hundred components. */
export const EXTERNAL_MAX_BYTES = 2_000_000;

/** Popular vendors whose status pages speak the Statuspage API. */
export const VENDOR_PRESETS: ReadonlyArray<{ name: string; url: string }> = [
  { name: "GitHub", url: "https://www.githubstatus.com" },
  { name: "Cloudflare", url: "https://www.cloudflarestatus.com" },
  { name: "Twilio", url: "https://status.twilio.com" },
  { name: "SendGrid", url: "https://status.sendgrid.com" },
  { name: "Discord", url: "https://discordstatus.com" },
  { name: "DigitalOcean", url: "https://status.digitalocean.com" },
  { name: "Datadog", url: "https://status.datadoghq.com" },
  { name: "Netlify", url: "https://www.netlifystatus.com" },
  { name: "Vercel", url: "https://www.vercel-status.com" },
  { name: "Zoom", url: "https://status.zoom.us" },
  { name: "Dropbox", url: "https://status.dropbox.com" },
  { name: "Atlassian (Jira)", url: "https://jira-software.status.atlassian.com" },
];

/**
 * Accepts "githubstatus.com", "https://www.githubstatus.com/" or the full API
 * URL, and returns the page URL plus its summary endpoint. https only.
 */
export function normalizeStatusPageUrl(input: string): { pageUrl: string; summaryUrl: string } {
  let raw = input.trim();
  if (!raw) throw new Error("Enter the vendor's status page address");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error("That doesn't look like a web address");
  }
  if (u.protocol !== "https:") throw new Error("Status page must use https");
  if (u.username || u.password) throw new Error("Remove the user name from the address");
  if (u.port) throw new Error("Status page can't use a custom port");
  // Keep any path prefix before /api/v2 (a few pages live under a path).
  const base = u.pathname.replace(/\/api\/v2(\/.*)?$/, "").replace(/\/+$/, "");
  const pageUrl = `https://${u.hostname.toLowerCase()}${base}`;
  return { pageUrl, summaryUrl: `${pageUrl}/api/v2/summary.json` };
}

const VENDOR_COMPONENT: Record<string, ComponentStatus> = {
  operational: "operational",
  degraded_performance: "degraded",
  partial_outage: "partial_outage",
  major_outage: "major_outage",
  under_maintenance: "maintenance",
};

const VENDOR_INDICATOR: Record<string, ComponentStatus> = {
  none: "operational",
  minor: "degraded",
  major: "partial_outage",
  critical: "major_outage",
  maintenance: "maintenance",
};

export function mapVendorComponentStatus(s: string | null | undefined): ComponentStatus | null {
  return (s && VENDOR_COMPONENT[s]) || null;
}

export function mapVendorIndicator(s: string | null | undefined): ComponentStatus | null {
  return (s && VENDOR_INDICATOR[s]) || null;
}

// Lenient: vendors add fields, and we only need a few.
const vComponent = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string().nullish(),
  group: z.boolean().nullish(),
  group_id: z.string().nullish(),
  position: z.number().nullish(),
});
const vIncident = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string().nullish(),
  impact: z.string().nullish(),
  shortlink: z.string().nullish(),
  components: z.array(z.object({ id: z.string() }).passthrough()).nullish(),
});
export const statuspageSummarySchema = z.object({
  page: z.object({ id: z.string().nullish(), name: z.string(), url: z.string().nullish() }).passthrough(),
  status: z.object({ indicator: z.string().nullish(), description: z.string().nullish() }).passthrough().nullish(),
  components: z.array(vComponent.passthrough()).nullish(),
  incidents: z.array(vIncident.passthrough()).nullish(),
});
export type StatuspageSummary = z.infer<typeof statuspageSummarySchema>;

export function parseStatuspageSummary(json: unknown): StatuspageSummary {
  const r = statuspageSummarySchema.safeParse(json);
  if (!r.success) throw new Error("That page doesn't serve a Statuspage-style status API (/api/v2/summary.json)");
  return r.data;
}

export interface VendorComponentOption {
  id: string;
  name: string;
  /** Group name for display, if the component sits in one. */
  groupName: string | null;
  isGroup: boolean;
  status: ComponentStatus | null;
}

/** Components a customer can pick, in the vendor's own order, groups first in their block. */
export function vendorComponentOptions(s: StatuspageSummary): VendorComponentOption[] {
  const comps = s.components ?? [];
  const byId = new Map(comps.map((c) => [c.id, c]));
  const sorted = [...comps].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const out: VendorComponentOption[] = [];
  for (const c of sorted) {
    if (c.group_id) continue;
    out.push({ id: c.id, name: c.name, groupName: null, isGroup: !!c.group, status: mapVendorComponentStatus(c.status) });
    if (c.group) {
      for (const child of sorted.filter((x) => x.group_id === c.id)) {
        out.push({ id: child.id, name: child.name, groupName: c.name, isGroup: false, status: mapVendorComponentStatus(child.status) });
      }
    }
  }
  // Children whose group we didn't see (shouldn't happen, but be safe).
  for (const c of sorted) {
    if (c.group_id && !byId.has(c.group_id)) out.push({ id: c.id, name: c.name, groupName: null, isGroup: false, status: mapVendorComponentStatus(c.status) });
  }
  return out;
}

export interface VendorReading {
  status: ComponentStatus;
  /** The vendor's name for what we watched: the page or one component. */
  label: string;
  /** The vendor's own open incident about it, if any. */
  incident: { name: string; link: string | null } | null;
}

/**
 * Status for one vendor component (or the whole page when no id is given).
 * Throws if the component has gone from the vendor's page.
 */
export function readVendorStatus(s: StatuspageSummary, vendorComponentId?: string | null): VendorReading {
  const open = (s.incidents ?? []).filter((i) => i.status !== "resolved" && i.status !== "postmortem");
  if (!vendorComponentId) {
    const status = mapVendorIndicator(s.status?.indicator) ?? "operational";
    const i = open[0];
    return { status, label: s.page.name, incident: i ? { name: i.name, link: i.shortlink ?? null } : null };
  }
  const comps = s.components ?? [];
  const c = comps.find((x) => x.id === vendorComponentId);
  if (!c) throw new Error("That component is no longer on the vendor's status page");
  const ids = new Set([c.id, ...comps.filter((x) => x.group_id === c.id).map((x) => x.id)]);
  let status = mapVendorComponentStatus(c.status) ?? "operational";
  // Group status is the worst of its children (vendors usually report it, but not always).
  for (const x of comps) if (x.group_id === c.id) status = worst(status, mapVendorComponentStatus(x.status) ?? "operational");
  const i = open.find((x) => (x.components ?? []).some((y) => ids.has(y.id)));
  return { status, label: `${s.page.name} ${c.name}`, incident: i ? { name: i.name, link: i.shortlink ?? null } : null };
}

const RANK: Record<ComponentStatus, number> = { operational: 0, maintenance: 1, degraded: 2, partial_outage: 3, major_outage: 4 };
function worst(a: ComponentStatus, b: ComponentStatus): ComponentStatus {
  return RANK[b] > RANK[a] ? b : a;
}

export function isOutage(s: ComponentStatus): boolean {
  return s === "degraded" || s === "partial_outage" || s === "major_outage";
}

export function impactForStatus(s: ComponentStatus): IncidentImpact {
  return s === "major_outage" ? "critical" : s === "partial_outage" ? "major" : s === "degraded" ? "minor" : "none";
}

export type VendorAction =
  | { kind: "none" }
  | { kind: "open_incident"; status: ComponentStatus }
  | { kind: "update_incident"; status: ComponentStatus; worse: boolean }
  | { kind: "resolve_incident"; then: ComponentStatus }
  | { kind: "set_status"; status: ComponentStatus }
  | { kind: "clear_status" };

/**
 * What to do when the vendor's status moves from `prev` to `next`.
 * `prev` null = first reading, treated as operational so a vendor that is
 * already down when you connect it is mirrored straight away.
 */
export function vendorAction(
  prev: ComponentStatus | null,
  next: ComponentStatus,
  opts: { autoIncident: boolean; openIncident: boolean },
): VendorAction {
  const from = prev ?? "operational";
  if (from === next) return { kind: "none" };
  if (opts.autoIncident) {
    if (isOutage(next)) {
      return opts.openIncident
        ? { kind: "update_incident", status: next, worse: RANK[next] > RANK[from] }
        : { kind: "open_incident", status: next };
    }
    if (opts.openIncident) return { kind: "resolve_incident", then: next };
  }
  return next === "operational" ? { kind: "clear_status" } : { kind: "set_status", status: next };
}
