import {
  activeHost,
  lastNDays,
  overallStatus,
  type Component,
  type ComponentGroup,
  type Incident,
  type Maintenance,
  type Page,
  type PageLocation,
  type PageSummary,
} from "@systemvigil/core";
import { refs, withId } from "./refs";

/**
 * Rebuild the denormalized summary doc that the public status page reads.
 * Call after anything visible on the page changes.
 */
export async function rebuildSummary(orgId: string, pageId: string, now = Date.now()): Promise<PageSummary> {
  const [pageSnap, groupsSnap, compsSnap, incSnap, maintSnap, locSnap] = await Promise.all([
    refs.page(orgId, pageId).get(),
    refs.groups(orgId, pageId).orderBy("order").get(),
    refs.components(orgId, pageId).orderBy("order").get(),
    refs.incidents(orgId, pageId).where("status", "!=", "resolved").get(),
    refs.maintenances(orgId, pageId).where("status", "in", ["scheduled", "in_progress"]).get(),
    refs.locations(orgId, pageId).orderBy("order").get(),
  ]);
  if (!pageSnap.exists) throw new Error(`Page ${orgId}/${pageId} not found`);
  const page = withId<Page>(pageSnap);
  const groups = groupsSnap.docs.map((d) => withId<ComponentGroup>(d));
  const comps = compsSnap.docs.map((d) => withId<Component>(d));
  const days = lastNDays(90, now);

  const maints = maintSnap.docs.map((d) => withId<Maintenance>(d)).filter((m) => !m.internal);
  const summary: PageSummary = {
    page: { id: page.id, name: page.name, slug: page.slug, homepageUrl: page.homepageUrl, branding: page.branding, host: activeHost(page), private: !!page.access?.private },
    overall: overallStatus(comps.map((c) => c.status)),
    groups,
    locations: locSnap.docs.map((d) => withId<PageLocation>(d)),
    components: comps.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description ?? "",
      groupId: c.groupId ?? null,
      status: c.status,
      order: c.order,
      locationIds: c.locationIds ?? [],
      locationStatus: c.locationStatus ?? {},
      uptime: days.map((d) => c.recentUptime?.[d] ?? { date: d, totalMinutes: 0, degradedMinutes: 0, partialMinutes: 0, majorMinutes: 0, maintenanceMinutes: 0 }),
    })),
    activeIncidents: incSnap.docs.map((d) => withId<Incident>(d)).filter((i) => !i.internal).sort((a, b) => b.createdAt - a.createdAt),
    activeMaintenances: maints.filter((m) => m.status === "in_progress").sort((a, b) => a.scheduledStart - b.scheduledStart),
    upcomingMaintenances: maints.filter((m) => m.status === "scheduled").sort((a, b) => a.scheduledStart - b.scheduledStart),
    updatedAt: now,
  };
  await refs.summary(orgId, pageId).set(summary);
  return summary;
}

export async function getSummaryBySlug(slug: string): Promise<{ orgId: string; pageId: string; summary: PageSummary } | null> {
  const s = await refs.slug(slug).get();
  if (!s.exists) return null;
  const { orgId, pageId } = s.data() as { orgId: string; pageId: string };
  const snap = await refs.summary(orgId, pageId).get();
  const summary = snap.exists ? (snap.data() as PageSummary) : await rebuildSummary(orgId, pageId);
  return { orgId, pageId, summary };
}

export async function resolveSlug(slug: string): Promise<{ orgId: string; pageId: string } | null> {
  const s = await refs.slug(slug).get();
  return s.exists ? (s.data() as { orgId: string; pageId: string }) : null;
}
