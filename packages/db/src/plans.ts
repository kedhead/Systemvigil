import {
  INTEGRATION_FEATURE,
  activeHost,
  activeUnderCap,
  assertWithinLimit,
  entitlementsFor,
  inviteIsOpen,
  type Entitlements,
  type Feature,
  type Integration,
  type Invite,
  type LimitKey,
  type Metric,
  type Monitor,
  type Org,
  type Page,
  type PlanState,
} from "@systemvigil/core";
import { refs } from "./refs";

/** What the org's plan (or trial) allows right now. */
export async function getEntitlements(orgId: string, now = Date.now()): Promise<Entitlements> {
  const snap = await refs.org(orgId).get();
  return entitlementsFor(snap.data() as Org | undefined, now);
}

async function countConfirmedSubscribers(orgId: string): Promise<number> {
  const pages = await refs.org(orgId).collection("pages").select().get();
  const counts = await Promise.all(
    pages.docs.map(async (p) => (await refs.subscribers(orgId, p.id).where("confirmed", "==", true).count().get()).data().count),
  );
  return counts.reduce((a, b) => a + b, 0);
}

/** Current usage against each plan limit. Metrics arrive in a later release. */
export async function getUsage(orgId: string): Promise<Record<LimitKey, number>> {
  const org = refs.org(orgId);
  const [pages, subscribers, members, monitors, metrics] = await Promise.all([
    org.collection("pages").count().get().then((s) => s.data().count),
    countConfirmedSubscribers(orgId),
    // Seats: members plus invitations that can still be accepted.
    Promise.all([
      refs.members(orgId).count().get(),
      refs.invites().where("orgId", "==", orgId).get(),
    ]).then(([m, i]) => m.data().count + i.docs.filter((d) => inviteIsOpen(d.data() as Invite, Date.now())).length),
    refs.monitors(orgId).count().get().then((s) => s.data().count),
    refs.metrics(orgId).count().get().then((s) => s.data().count),
  ]);
  return { pages, subscribers, members, metrics, monitors };
}

/** Throws a PlanLimitError when the org can't add `adding` more of `key`. */
export async function enforceLimit(orgId: string, key: LimitKey, adding = 1, now = Date.now()): Promise<Entitlements> {
  const e = await getEntitlements(orgId, now);
  if (adding <= 0 || e.limits[key] === Number.POSITIVE_INFINITY) return e;
  const usage = await getUsage(orgId);
  assertWithinLimit(e, key, usage[key], adding);
  return e;
}

/** Paid things the org has set up, for the "not covered by your plan" notice. */
export async function getPlanState(orgId: string): Promise<PlanState & { minIntervalSeconds: number }> {
  const org = refs.org(orgId);
  const [usage, orgSnap, pages, monitors, integrations, external] = await Promise.all([
    getUsage(orgId),
    org.get(),
    org.collection("pages").get(),
    refs.monitors(orgId).select("intervalSeconds").get(),
    refs.integrations(orgId).where("enabled", "==", true).select("type").get(),
    refs.externalSources().where("orgId", "==", orgId).where("enabled", "==", true).count().get(),
  ]);
  const o = orgSnap.data() as Org | undefined;
  const min = entitlementsFor(o).minCheckIntervalSeconds;
  const ps = pages.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Page, "id">) }));
  const [smsSubscribers, mapPages] = await Promise.all([
    Promise.all(ps.map(async (p) => (await refs.subscribers(orgId, p.id).where("channel", "==", "sms").where("confirmed", "==", true).count().get()).data().count))
      .then((c) => c.reduce((a, b) => a + b, 0)),
    Promise.all(ps.map(async (p) => (await refs.locations(orgId, p.id).where("lat", "!=", null).limit(1).get()).size))
      .then((c) => c.reduce((a, b) => a + b, 0)),
  ]);
  const byFeature: Partial<Record<Feature, number>> = {};
  for (const d of integrations.docs) {
    const f = INTEGRATION_FEATURE[(d.data() as Pick<Integration, "type">).type];
    if (f) byFeature[f] = (byFeature[f] ?? 0) + 1;
  }
  const b = (p: Page) => p.branding ?? ({} as Page["branding"]);
  return {
    usage,
    minIntervalSeconds: min,
    fastMonitors: monitors.docs.filter((d) => ((d.data() as Pick<Monitor, "intervalSeconds">).intervalSeconds ?? min) < min).length,
    customDomains: ps.filter((p) => activeHost(p)).length,
    privatePages: ps.filter((p) => p.access?.private).length,
    whiteLabelPages: ps.filter((p) => b(p).hidePoweredBy).length,
    customCssPages: ps.filter((p) => b(p).customCss).length,
    customCodePages: ps.filter((p) => b(p).customHeaderHtml || b(p).customFooterHtml || b(p).customHeadTags || b(p).customJs).length,
    customEmailDomains: ps.filter((p) => p.emailDomain).length,
    ssoEnabled: !!o?.sso?.enabled,
    smsSubscribers,
    integrations: byFeature,
    externalSources: external.data().count,
    locationMapPages: mapPages,
  };
}

/** Monitor ids that may run under the org's plan (the oldest, up to the cap). */
export function runnableMonitors(e: Entitlements, monitors: Pick<Monitor, "id" | "createdAt" | "enabled">[]): Set<string> {
  return activeUnderCap(monitors.filter((m) => m.enabled), e.limits.monitors);
}

/** Metric ids shown under the org's plan. */
export function shownMetrics(e: Entitlements, metrics: Pick<Metric, "id" | "createdAt">[]): Set<string> {
  return activeUnderCap(metrics, e.limits.metrics);
}

/** Monitor ids that run under the org's plan right now. */
export async function monitorsWithinPlan(orgId: string, now = Date.now()): Promise<Set<string>> {
  const e = await getEntitlements(orgId, now);
  const all = await refs.monitors(orgId).select("createdAt", "enabled").get();
  return runnableMonitors(e, all.docs.map((d) => ({ id: d.id, ...(d.data() as Pick<Monitor, "createdAt" | "enabled">) })));
}
