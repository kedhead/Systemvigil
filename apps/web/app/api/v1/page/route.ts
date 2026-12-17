import { STATUS_LABELS } from "@systemvigil/core";
import { appUrl, rebuildSummary, refs } from "@systemvigil/db";
import { handleApi } from "@/lib/api";

/** GET /api/v1/page: the page and its overall status. */
export function GET(req: Request) {
  return handleApi(req, "read", async ({ orgId, pageId }) => {
    const snap = await refs.summary(orgId, pageId).get();
    const s = snap.exists ? (snap.data() as Awaited<ReturnType<typeof rebuildSummary>>) : await rebuildSummary(orgId, pageId);
    return {
      id: pageId,
      name: s.page.name,
      slug: s.page.slug,
      url: appUrl(`/s/${s.page.slug}`),
      status: { indicator: s.overall, description: STATUS_LABELS[s.overall] },
      active_incident_ids: s.activeIncidents.map((i) => i.id),
      active_maintenance_ids: s.activeMaintenances.map((m) => m.id),
      upcoming_maintenance_ids: s.upcomingMaintenances.map((m) => m.id),
      updated_at: new Date(s.updatedAt).toISOString(),
    };
  });
}
