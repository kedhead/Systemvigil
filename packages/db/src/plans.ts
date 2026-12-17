import { assertWithinLimit, entitlementsFor, inviteIsOpen, type Entitlements, type Invite, type LimitKey, type Org } from "@systemvigil/core";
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
