import {
  STATUS_SEVERITY,
  type AlertRule,
  type ComponentStatus,
  type EventKind,
  type IncidentImpact,
  type Monitor,
  type UptimeDay,
} from "./types";

// ---------- Status ----------

export function overallStatus(statuses: ComponentStatus[]): ComponentStatus {
  let worst: ComponentStatus = "operational";
  for (const s of statuses) if (STATUS_SEVERITY[s] > STATUS_SEVERITY[worst]) worst = s;
  return worst;
}

export const OVERALL_HEADLINE: Record<ComponentStatus, string> = {
  operational: "All systems operational",
  maintenance: "Scheduled maintenance in progress",
  degraded: "Some systems are degraded",
  partial_outage: "Partial system outage",
  major_outage: "Major system outage",
};

// ---------- Uptime rollups ----------

/** UTC day key, yyyy-mm-dd. */
export function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function emptyDay(date: string): UptimeDay {
  return { date, totalMinutes: 0, degradedMinutes: 0, partialMinutes: 0, majorMinutes: 0, maintenanceMinutes: 0 };
}

/** Add `minutes` spent in `status` to a day rollup (returns a new object). */
export function addMinutes(day: UptimeDay, status: ComponentStatus, minutes: number): UptimeDay {
  const d = { ...day, totalMinutes: day.totalMinutes + minutes };
  if (status === "degraded") d.degradedMinutes += minutes;
  if (status === "partial_outage") d.partialMinutes += minutes;
  if (status === "major_outage") d.majorMinutes += minutes;
  if (status === "maintenance") d.maintenanceMinutes += minutes;
  return d;
}

/**
 * Uptime % for a day. Major outage counts fully as down, partial outage
 * counts 30% (same convention most status products use), degraded and
 * maintenance do not count against uptime. Returns null for no data.
 */
export function uptimePercent(day: UptimeDay | undefined | null): number | null {
  if (!day || day.totalMinutes <= 0) return null;
  const down = day.majorMinutes + day.partialMinutes * 0.3;
  return Math.max(0, Math.min(100, ((day.totalMinutes - down) / day.totalMinutes) * 100));
}

export function aggregateUptime(days: Array<UptimeDay | null | undefined>): number | null {
  let total = 0;
  let down = 0;
  for (const d of days) {
    if (!d || d.totalMinutes <= 0) continue;
    total += d.totalMinutes;
    down += d.majorMinutes + d.partialMinutes * 0.3;
  }
  return total > 0 ? ((total - down) / total) * 100 : null;
}

/** Worst status seen during a day, for colouring the bar. */
export function dayLevel(day: UptimeDay | undefined | null): "none" | "ok" | "maintenance" | "degraded" | "partial" | "major" {
  if (!day || day.totalMinutes <= 0) return "none";
  if (day.majorMinutes > 0) return "major";
  if (day.partialMinutes > 0) return "partial";
  if (day.degradedMinutes > 0) return "degraded";
  if (day.maintenanceMinutes > 0) return "maintenance";
  return "ok";
}

/** The last `n` day keys ending today (oldest first). */
export function lastNDays(n: number, now = Date.now()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(dayKey(now - i * 86_400_000));
  return out;
}

/** Keep only the most recent `n` days of a recentUptime map. */
export function trimRecent(map: Record<string, UptimeDay>, n = 90, now = Date.now()): Record<string, UptimeDay> {
  const keep = new Set(lastNDays(n, now));
  const out: Record<string, UptimeDay> = {};
  for (const [k, v] of Object.entries(map)) if (keep.has(k)) out[k] = v;
  return out;
}

// ---------- Monitors ----------

export interface CheckOutcome {
  ok: boolean;
  statusCode?: number;
  latencyMs: number;
  error?: string;
}

export interface MonitorTransition {
  next: Pick<Monitor, "state" | "consecutiveFailures" | "consecutiveSuccesses">;
  /** "down" when the monitor just crossed the failure threshold, "up" when it recovered. */
  changed: "down" | "up" | null;
}

export function evaluateCheck(
  monitor: Pick<Monitor, "state" | "consecutiveFailures" | "consecutiveSuccesses" | "failureThreshold" | "recoveryThreshold">,
  outcome: Pick<CheckOutcome, "ok">,
): MonitorTransition {
  if (outcome.ok) {
    const successes = monitor.consecutiveSuccesses + 1;
    const recovered = monitor.state === "down" && successes >= monitor.recoveryThreshold;
    const state = monitor.state === "down" && !recovered ? "down" : "up";
    return {
      next: { state, consecutiveFailures: 0, consecutiveSuccesses: successes },
      changed: recovered ? "up" : null,
    };
  }
  const failures = monitor.consecutiveFailures + 1;
  const wentDown = monitor.state !== "down" && failures >= monitor.failureThreshold;
  const state = monitor.state === "down" || wentDown ? "down" : monitor.state === "unknown" ? "unknown" : "up";
  return {
    next: { state, consecutiveFailures: failures, consecutiveSuccesses: 0 },
    changed: wentDown ? "down" : null,
  };
}

export function isExpectedResponse(
  monitor: Pick<Monitor, "expectedStatusMin" | "expectedStatusMax" | "keyword">,
  statusCode: number,
  body: string | null,
): { ok: boolean; error?: string } {
  if (statusCode < monitor.expectedStatusMin || statusCode > monitor.expectedStatusMax) {
    return { ok: false, error: `Unexpected status ${statusCode}` };
  }
  if (monitor.keyword && (body == null || !body.includes(monitor.keyword))) {
    return { ok: false, error: `Keyword "${monitor.keyword}" not found` };
  }
  return { ok: true };
}

// ---------- Alert rules ----------

export interface AlertEvent {
  kind: EventKind;
  impact: IncidentImpact;
  componentIds: string[];
}

function localHour(now: number, tz: string): number {
  try {
    const h = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(new Date(now));
    return Number(h) % 24;
  } catch {
    return new Date(now).getUTCHours();
  }
}

export function inQuietHours(q: AlertRule["quietHours"], now = Date.now()): boolean {
  if (!q.enabled || q.startHour === q.endHour) return false;
  const h = localHour(now, q.tz);
  // Window may wrap midnight, e.g. 22 -> 7.
  return q.startHour < q.endHour ? h >= q.startHour && h < q.endHour : h >= q.startHour || h < q.endHour;
}

export function componentsMatch(wanted: string[], affected: string[]): boolean {
  if (wanted.length === 0) return true;
  if (affected.length === 0) return true; // page-wide event
  return affected.some((c) => wanted.includes(c));
}

export function ruleMatches(rule: AlertRule, event: AlertEvent, channel: AlertRule["channels"][number], now = Date.now()): boolean {
  if (!rule.enabled) return false;
  if (!rule.channels.includes(channel)) return false;
  if (!rule.events.includes(event.kind)) return false;
  if (event.kind.startsWith("incident.") && !rule.impacts.includes(event.impact)) return false;
  if (!componentsMatch(rule.componentIds, event.componentIds)) return false;
  if (inQuietHours(rule.quietHours, now) && !(rule.criticalBypassesQuietHours && event.impact === "critical")) return false;
  return true;
}
