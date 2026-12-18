import {
  STATUS_SEVERITY,
  type AlertRule,
  type Audience,
  type Member,
  type Subscriber,
  type Team,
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

export function inQuietHours(q: Team["quietHours"], now = Date.now()): boolean {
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

/**
 * Scope check that also understands whole groups. `groupOf` maps component id
 * to its group id. Empty components and groups = everything.
 */
export function scopeMatches(
  scope: { componentIds: string[]; groupIds?: string[] },
  affected: string[],
  groupOf: ReadonlyMap<string, string | null | undefined>,
): boolean {
  const groups = scope.groupIds ?? [];
  if (scope.componentIds.length === 0 && groups.length === 0) return true;
  if (affected.length === 0) return true; // page-wide event
  return affected.some((c) => scope.componentIds.includes(c) || groups.includes(groupOf.get(c) ?? "\u0000"));
}

/** Components a team covers, with groups expanded. null = every component. */
export function teamComponentIds(team: Pick<Team, "componentIds" | "groupIds">, groupOf: ReadonlyMap<string, string | null | undefined>): Set<string> | null {
  if (team.componentIds.length === 0 && team.groupIds.length === 0) return null;
  const out = new Set(team.componentIds);
  for (const [cid, gid] of groupOf) if (gid && team.groupIds.includes(gid)) out.add(cid);
  return out;
}

/**
 * Does an event reach this team automatically? `explicit` = the poster picked
 * the team by hand, which skips the scope, event and impact filters but still
 * honours quiet hours (with the critical bypass).
 */
export function teamMatches(
  team: Team,
  event: AlertEvent,
  groupOf: ReadonlyMap<string, string | null | undefined>,
  now = Date.now(),
  explicit = false,
): boolean {
  if (!team.enabled) return false;
  if (!explicit) {
    if (!team.events.includes(event.kind)) return false;
    if (event.kind.startsWith("incident.") && !team.impacts.includes(event.impact)) return false;
    if (!scopeMatches(team, event.componentIds, groupOf)) return false;
  }
  if (inQuietHours(team.quietHours, now) && !(team.criticalBypassesQuietHours && event.impact === "critical")) return false;
  return true;
}

export type RecipientKind = "personal" | "team" | "subscriber";

export interface Recipient {
  email: string;
  kind: RecipientKind;
  /** Rule name, team name, or subscriber id depending on kind. */
  ruleName?: string;
  teamId?: string;
  teamName?: string;
  uid?: string;
  subscriberId?: string;
  subscriberToken?: string;
}

/** A signed-in user who should get a push on their phones. */
export interface PushRecipient {
  uid: string;
  via: "personal" | "team";
  ruleName?: string;
  teamId?: string;
  teamName?: string;
}

export interface SmsRecipient {
  phone: string;
  subscriberId: string;
}

export interface RecipientPlan {
  emails: Recipient[];
  /** SMS subscribers, one per number. */
  sms: SmsRecipient[];
  /** One entry per user, personal rule first, then team. */
  push: PushRecipient[];
  /** Names of teams that matched (even if every address was already covered). */
  teamNames: string[];
}

/**
 * Work out who gets an event, one email per address. Precedence when someone
 * qualifies more than one way: personal alert rule, then team, then public
 * subscription. Internal events never reach subscribers.
 */
export function planRecipients(input: {
  event: AlertEvent;
  audience: Audience;
  internal?: boolean;
  subscribers: Subscriber[];
  teams: Team[];
  rules: AlertRule[];
  members: ReadonlyMap<string, Pick<Member, "email" | "mutedTeamIds" | "teamPush">>;
  groupOf: ReadonlyMap<string, string | null | undefined>;
  now?: number;
}): RecipientPlan {
  const now = input.now ?? Date.now();
  const byEmail = new Map<string, Recipient>();
  const add = (r: Recipient) => {
    const key = r.email.trim().toLowerCase();
    if (key && !byEmail.has(key)) byEmail.set(key, { ...r, email: key });
  };

  // 1. Personal alert rules (one email per member even if several rules match).
  const push = new Map<string, PushRecipient>();
  const addPush = (r: PushRecipient) => {
    if (!push.has(r.uid)) push.set(r.uid, r);
  };
  for (const rule of input.rules) {
    const member = input.members.get(rule.uid);
    if (!member) continue;
    if (ruleMatches(rule, input.event, "email", now)) add({ email: member.email, kind: "personal", uid: rule.uid, ruleName: rule.name });
    if (ruleMatches(rule, input.event, "push", now)) addPush({ uid: rule.uid, via: "personal", ruleName: rule.name });
  }

  // 2. Teams.
  const picked = input.audience.teams === "auto" ? null : new Set(input.audience.teams);
  const teamNames: string[] = [];
  for (const team of input.teams) {
    if (picked && !picked.has(team.id)) continue;
    if (!teamMatches(team, input.event, input.groupOf, now, picked !== null)) continue;
    teamNames.push(team.name);
    for (const uid of team.memberUids) {
      const m = input.members.get(uid);
      if (!m || m.mutedTeamIds?.includes(team.id)) continue;
      add({ email: m.email, kind: "team", uid, teamId: team.id, teamName: team.name });
      // Team push is on unless the team is email-only or the member turned it off.
      if (team.push !== false && m.teamPush !== false) addPush({ uid, via: "team", teamId: team.id, teamName: team.name });
    }
    for (const email of team.emails) add({ email, kind: "team", teamId: team.id, teamName: team.name });
  }

  // 3. Public subscribers.
  const sms = new Map<string, SmsRecipient>();
  if (input.audience.subscribers && !input.internal) {
    for (const sub of input.subscribers) {
      if (!sub.confirmed) continue;
      if (!scopeMatches(sub, input.event.componentIds, input.groupOf)) continue;
      if (sub.channel === "sms") {
        if (!sms.has(sub.target)) sms.set(sub.target, { phone: sub.target, subscriberId: sub.id });
        continue;
      }
      add({ email: sub.target, kind: "subscriber", subscriberId: sub.id, subscriberToken: sub.token });
    }
  }

  return { emails: [...byEmail.values()], sms: [...sms.values()], push: [...push.values()], teamNames };
}
