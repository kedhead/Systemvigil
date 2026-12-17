import { revalidatePath } from "next/cache";
import { apiCreateMaintenanceSchema, maintenanceToApi, type Maintenance } from "@systemvigil/core";
import { createMaintenance, refs, withId } from "@systemvigil/db";
import { ApiError, assertComponents, assertLocations, handleApi, jsonBody } from "@/lib/api";

const OPEN = ["scheduled", "in_progress"];

/** GET /api/v1/maintenance?status=upcoming|all&limit=25 (latest start first, max 100) */
export function GET(req: Request) {
  return handleApi(req, "read", async ({ orgId, pageId }) => {
    const q = new URL(req.url).searchParams;
    const status = q.get("status") ?? "all";
    if (!["upcoming", "all"].includes(status)) throw new ApiError(422, "invalid_request", "status must be upcoming or all");
    const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 25));
    const snap = await refs.maintenances(orgId, pageId).orderBy("scheduledStart", "desc").limit(status === "all" ? limit : 100).get();
    return snap.docs
      .map((d) => withId<Maintenance>(d))
      .filter((m) => status === "all" || OPEN.includes(m.status))
      .slice(0, limit)
      .map(maintenanceToApi);
  });
}

/** POST /api/v1/maintenance */
export function POST(req: Request) {
  return handleApi(req, "write", async ({ orgId, pageId, key, audit }) => {
    const v = apiCreateMaintenanceSchema.parse(await jsonBody(req));
    await assertComponents(orgId, pageId, v.component_ids);
    await assertLocations(orgId, pageId, v.location_ids);
    const id = await createMaintenance(orgId, pageId, {
      title: v.title, description: v.description, componentIds: v.component_ids, locationIds: v.location_ids, scheduledStart: v.scheduled_start, scheduledEnd: v.scheduled_end,
      autoStartEnd: v.auto_start_end, notify: v.notify, internal: v.internal, createdBy: `api:${key.id}`,
    });
    await audit("maintenance.scheduled", { type: "maintenance", id, name: v.title }, {
      start: new Date(v.scheduled_start).toISOString(), end: new Date(v.scheduled_end).toISOString(), notified: v.notify,
    });
    revalidatePath("/dashboard", "layout");
    return maintenanceToApi(withId<Maintenance>(await refs.maintenances(orgId, pageId).doc(id).get()));
  }, 201);
}
