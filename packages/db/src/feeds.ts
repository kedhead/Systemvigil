import { statusWord, type FeedItem, type Incident, type Maintenance } from "@systemvigil/core";
import { appUrl } from "./email";
import { INCIDENT_STATUS_LABEL } from "./incidents";
import { refs, withId } from "./refs";

/** Absolute public URL. On a live custom domain, paths sit at its root (the proxy maps them back). */
export function publicPageUrl(slug: string, path = "", host?: string | null): string {
  return host ? `https://${host}${path}` : appUrl(`/s/${slug}${path}`);
}

/**
 * Public incidents and maintenance for feeds, newest activity first.
 * Internal-only items never appear.
 */
export async function loadFeedItems(orgId: string, pageId: string, slug: string, now = Date.now(), host?: string | null): Promise<FeedItem[]> {
  const since = now - 90 * 86_400_000;
  const [inc, maint] = await Promise.all([
    refs.incidents(orgId, pageId).where("createdAt", ">=", since).orderBy("createdAt", "desc").limit(50).get(),
    refs.maintenances(orgId, pageId).where("scheduledStart", ">=", since).orderBy("scheduledStart", "desc").limit(50).get(),
  ]);
  const items: FeedItem[] = [
    ...inc.docs.map((d) => withId<Incident>(d)).filter((i) => !i.internal).map((i): FeedItem => ({
      kind: "incident", id: i.id, title: i.title, url: publicPageUrl(slug, `/incidents/${i.id}`, host), at: i.createdAt, updatedAt: i.updatedAt, status: i.status,
      updates: [...i.updates].sort((a, b) => b.createdAt - a.createdAt).map((u) => ({ at: u.createdAt, label: INCIDENT_STATUS_LABEL[u.status] ?? statusWord(u.status), message: u.message })),
    })),
    ...maint.docs.map((d) => withId<Maintenance>(d)).filter((m) => !m.internal).map((m): FeedItem => ({
      kind: "maintenance", id: m.id, title: m.title, url: publicPageUrl(slug, `/maintenance/${m.id}`, host), at: m.scheduledStart, updatedAt: m.updatedAt, status: m.status,
      window: { start: m.scheduledStart, end: m.scheduledEnd },
      updates: [
        ...[...(m.updates ?? [])].sort((a, b) => b.createdAt - a.createdAt).map((u) => ({ at: u.createdAt, label: statusWord(u.status), message: u.message })),
        ...(m.description ? [{ at: m.createdAt, label: "Scheduled", message: m.description }] : []),
      ],
    })),
  ];
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** The most recent public incident, for "days since last incident". */
export async function lastPublicIncident(orgId: string, pageId: string): Promise<Incident | null> {
  const snap = await refs.incidents(orgId, pageId).orderBy("createdAt", "desc").limit(10).get();
  return snap.docs.map((d) => withId<Incident>(d)).find((i) => !i.internal) ?? null;
}
