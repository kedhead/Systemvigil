import { Timestamp } from "firebase-admin/firestore";
import {
  addMinutes,
  dayKey,
  emptyDay,
  effectiveIntervalSeconds,
  evaluateCheck,
  trimRecent,
  type Component,
  type Entitlements,
  type Maintenance,
  type Monitor,
} from "@systemvigil/core";
import {
  addIncidentUpdate,
  createIncident,
  recordAudit,
  firestore,
  rebuildSummary,
  recordMetricPoints,
  setComponentStatus,
  recomputeComponentStatuses,
  refs,
  runDomainChecks,
  runEmailDomainChecks,
  billSmsOverage,
  getEntitlements,
  purgeUnconfirmed,
  runnableMonitors,
  runExternalSources,
  transitionMaintenance,
  withId,
} from "@systemvigil/db";
import { runHttpCheck } from "./checks";

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const item = items[i++]!;
        try {
          await fn(item);
        } catch (e) {
          console.error("[worker] job failed", e);
        }
      }
    }),
  );
}

/** Run every enabled monitor whose nextRunAt has passed. */
export async function runDueMonitors(now = Date.now()) {
  const due = await firestore().collectionGroup("monitors").where("nextRunAt", "<=", now).get();
  // What each org's plan allows, worked out once per tick.
  const plans = new Map<string, Promise<{ ent: Entitlements; runnable: Set<string> }>>();
  const planFor = (orgId: string) => {
    if (!plans.has(orgId)) {
      plans.set(orgId, (async () => {
        const ent = await getEntitlements(orgId, now);
        if (ent.limits.monitors === Number.POSITIVE_INFINITY) return { ent, runnable: new Set<string>(["*"]) };
        const all = await refs.monitors(orgId).select("createdAt", "enabled").get();
        return { ent, runnable: runnableMonitors(ent, all.docs.map((d) => ({ id: d.id, ...(d.data() as Pick<Monitor, "createdAt" | "enabled">) }))) };
      })());
    }
    return plans.get(orgId)!;
  };
  let ran = 0;
  let paused = 0;
  await pool(due.docs, 10, async (snap) => {
    const m = withId<Monitor>(snap);
    if (!m.enabled) return;
    const { ent, runnable } = await planFor(m.orgId);
    const interval = effectiveIntervalSeconds(ent, m.intervalSeconds);
    const allowed = runnable.has("*") || runnable.has(m.id);
    // Claim the run: fails if another tick touched this monitor since we read it.
    try {
      await snap.ref.update({ nextRunAt: now + interval * 1000, planPaused: !allowed }, { lastUpdateTime: snap.updateTime });
    } catch {
      return;
    }
    // Over the plan's monitor limit after a downgrade: keep the schedule, skip the check.
    if (!allowed) {
      paused++;
      return;
    }
    ran++;
    const outcome = await runHttpCheck(m);
    const { next, changed } = evaluateCheck(m, outcome);
    await refs.checkResults(m.orgId, m.id).add({
      at: now,
      ok: outcome.ok,
      statusCode: outcome.statusCode ?? null,
      latencyMs: outcome.latencyMs,
      error: outcome.error ?? null,
      expiresAt: Timestamp.fromMillis(now + 7 * 86_400_000),
    });
    // Response time metric: successful checks only, so timeouts don't swamp the chart.
    if (m.metricId && outcome.ok) {
      await recordMetricPoints(m.orgId, m.metricId, [{ t: now, v: outcome.latencyMs }], now).catch((e) => console.error("[worker] metric", e));
    }
    const patch: Partial<Monitor> = {
      ...next,
      lastCheckedAt: now,
      lastLatencyMs: outcome.latencyMs,
      lastError: outcome.error ?? null,
    };

    const sys = { actorUid: null, actorEmail: null, via: "system" as const, at: now };
    if (changed === "down") {
      const comp = await refs.components(m.orgId, m.pageId).doc(m.componentId).get();
      const loc = m.locationId ? (await refs.locations(m.orgId, m.pageId).doc(m.locationId).get()).data()?.name : null;
      const name = `${(comp.data() as Component | undefined)?.name ?? m.name}${loc ? ` in ${loc}` : ""}`;
      if (m.autoIncident) {
        patch.openIncidentId = await createIncident(m.orgId, m.pageId, {
          title: `${name} is unavailable`,
          message: `Our automated checks detected that ${name} is not responding as expected (${outcome.error ?? "check failed"}). We're investigating.`,
          status: "investigating",
          impact: "major",
          componentIds: [m.componentId],
          componentStatus: "major_outage",
          locationIds: m.locationId ? [m.locationId] : [],
          notify: true,
          autoCreatedByMonitorId: m.id,
        }, now);
        await recordAudit(m.orgId, { ...sys, action: "incident.created", target: { type: "incident", id: patch.openIncidentId, name: `${name} is unavailable` }, details: { by: `uptime check ${m.name}`, error: outcome.error ?? null } });
      } else {
        await setComponentStatus(m.orgId, m.pageId, [m.componentId], "major_outage", m.locationId ? [m.locationId] : undefined);
        await recordAudit(m.orgId, { ...sys, action: "component.status_changed", target: { type: "component", id: m.componentId, name }, details: { to: "major_outage", by: `uptime check ${m.name}` } });
        await rebuildSummary(m.orgId, m.pageId, now);
      }
    } else if (changed === "up") {
      if (m.openIncidentId) {
        const inc = await refs.incidents(m.orgId, m.pageId).doc(m.openIncidentId).get();
        if (inc.exists && inc.data()!.status !== "resolved") {
          await addIncidentUpdate(m.orgId, m.pageId, m.openIncidentId, {
            status: "resolved",
            message: "Automated checks are passing again. This incident has been resolved.",
            notify: true,
          }, now);
          await recordAudit(m.orgId, { ...sys, action: "incident.resolved", target: { type: "incident", id: m.openIncidentId }, details: { by: `uptime check ${m.name}` } });
        }
        patch.openIncidentId = null;
      } else {
        await recomputeComponentStatuses(m.orgId, m.pageId, [m.componentId]);
        await rebuildSummary(m.orgId, m.pageId, now);
      }
    }
    await snap.ref.update(patch);
  });
  return { due: due.size, ran, paused };
}

/** Auto start/end maintenance windows. */
export async function runMaintenanceTimers(now = Date.now()) {
  const snap = await firestore().collectionGroup("maintenances").where("status", "in", ["scheduled", "in_progress"]).get();
  let started = 0;
  let completed = 0;
  await pool(snap.docs, 5, async (doc) => {
    const m = withId<Maintenance>(doc);
    if (!m.autoStartEnd) return;
    const pageRef = doc.ref.parent.parent!;
    const orgId = pageRef.parent.parent!.id;
    const pageId = pageRef.id;
    if (m.status === "scheduled" && now >= m.scheduledStart && now < m.scheduledEnd) {
      if (await transitionMaintenance(orgId, pageId, m.id, "start", { notify: true }, now)) {
        started++;
        await recordAudit(orgId, { actorUid: null, actorEmail: null, via: "system", at: now, action: "maintenance.started", target: { type: "maintenance", id: m.id, name: m.title }, details: { by: "schedule" } });
      }
    } else if (now >= m.scheduledEnd) {
      if (await transitionMaintenance(orgId, pageId, m.id, "complete", { notify: true }, now)) {
        completed++;
        await recordAudit(orgId, { actorUid: null, actorEmail: null, via: "system", at: now, action: "maintenance.completed", target: { type: "maintenance", id: m.id, name: m.title }, details: { by: "schedule" } });
      }
    }
  });
  return { started, completed };
}

/**
 * Add elapsed minutes in each component's current status to today's uptime
 * rollup (on the component for the 90-day bars, and in uptimeDays/ for full
 * history), then refresh page summaries.
 */
export async function runRollups(now = Date.now()) {
  const comps = await firestore().collectionGroup("components").get();
  const today = dayKey(now);
  const pages = new Set<string>();
  let updated = 0;
  await pool(comps.docs, 20, async (doc) => {
    const c = withId<Component & { lastRollupAt?: number }>(doc);
    const last = c.lastRollupAt ?? c.createdAt ?? now;
    // Cap the gap so a long worker outage doesn't count as one status.
    const minutes = Math.min(60, Math.floor((now - last) / 60_000));
    if (minutes <= 0) return;
    const recent = trimRecent({ ...(c.recentUptime ?? {}) }, 90, now);
    const day = addMinutes(recent[today] ?? emptyDay(today), c.status, minutes);
    recent[today] = day;
    const consumed = last + minutes * 60_000;
    await doc.ref.update({ recentUptime: recent, lastRollupAt: consumed });
    await doc.ref.collection("uptimeDays").doc(today).set(day);
    pages.add(doc.ref.parent.parent!.path);
    updated++;
  });
  for (const path of pages) {
    const [, orgId, , pageId] = path.split("/");
    await rebuildSummary(orgId!, pageId!, now).catch((e) => console.error("[worker] summary", path, e));
  }
  const domains = await runDomainChecks(now).catch((e) => {
    console.error("[worker] domains", e);
    return null;
  });
  const emailDomains = await runEmailDomainChecks(now).catch((e) => {
    console.error("[worker] email domains", e);
    return null;
  });
  // Invoice last month's extra texts during the first days of the month (idempotent per org).
  const smsBilling = new Date(now).getUTCDate() <= 3
    ? await billSmsOverage(now).catch((e) => {
        console.error("[worker] sms billing", e);
        return null;
      })
    : null;
  const unconfirmed = await purgeUnconfirmed(now).catch((e) => {
    console.error("[worker] purge unconfirmed", e);
    return null;
  });
  return { components: updated, pages: pages.size, domains, emailDomains, smsBilling, unconfirmed };
}

export async function tick(now = Date.now()) {
  const monitors = await runDueMonitors(now);
  const maintenance = await runMaintenanceTimers(now);
  const external = await runExternalSources(now).catch((e) => {
    console.error("[worker] external sources", e);
    return null;
  });
  return { monitors, maintenance, external };
}
