import { revalidatePath } from "next/cache";
import { apiCreateIncidentSchema, incidentToApi, type Incident } from "@systemvigil/core";
import { createIncident, refs, withId } from "@systemvigil/db";
import { ApiError, assertComponents, assertLocations, handleApi, jsonBody } from "@/lib/api";

/** GET /api/v1/incidents?status=open|resolved|all&limit=25 (newest first, max 100) */
export function GET(req: Request) {
  return handleApi(req, "read", async ({ orgId, pageId }) => {
    const q = new URL(req.url).searchParams;
    const status = q.get("status") ?? "all";
    if (!["open", "resolved", "all"].includes(status)) throw new ApiError(422, "invalid_request", "status must be open, resolved or all");
    const limit = Math.min(100, Math.max(1, Number(q.get("limit")) || 25));
    const snap = await refs.incidents(orgId, pageId).orderBy("createdAt", "desc").limit(status === "all" ? limit : 100).get();
    return snap.docs
      .map((d) => withId<Incident>(d))
      .filter((i) => status === "all" || (status === "resolved") === (i.status === "resolved"))
      .slice(0, limit)
      .map(incidentToApi);
  });
}

/** POST /api/v1/incidents */
export function POST(req: Request) {
  return handleApi(req, "write", async ({ orgId, pageId, key, audit }) => {
    const v = apiCreateIncidentSchema.parse(await jsonBody(req));
    await assertComponents(orgId, pageId, v.component_ids);
    await assertLocations(orgId, pageId, v.location_ids);
    const id = await createIncident(orgId, pageId, {
      title: v.title, message: v.message, status: v.status, impact: v.impact, componentIds: v.component_ids, locationIds: v.location_ids,
      componentStatus: v.component_status, notify: v.notify, internal: v.internal, createdBy: `api:${key.id}`,
    });
    await audit("incident.created", { type: "incident", id, name: v.title }, { status: v.status, impact: v.impact, notified: v.notify, internal: v.internal });
    revalidatePath("/dashboard", "layout");
    return incidentToApi(withId<Incident>(await refs.incidents(orgId, pageId).doc(id).get()));
  }, 201);
}
