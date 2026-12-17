import { revalidatePath } from "next/cache";
import { apiIncidentUpdateSchema, incidentToApi, type Incident } from "@systemvigil/core";
import { addIncidentUpdate, refs, withId } from "@systemvigil/db";
import { handleApi, jsonBody, notFound } from "@/lib/api";

/** POST /api/v1/incidents/:id/updates  { "status": "monitoring", "message": "…" } */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleApi(req, "write", async ({ orgId, pageId, key, audit }) => {
    const v = apiIncidentUpdateSchema.parse(await jsonBody(req));
    const ref = refs.incidents(orgId, pageId).doc(id);
    const before = await ref.get();
    if (!before.exists) throw notFound("Incident");
    await addIncidentUpdate(orgId, pageId, id, {
      status: v.status, message: v.message, impact: v.impact, componentStatus: v.component_status, notify: v.notify, createdBy: `api:${key.id}`,
    });
    await audit(v.status === "resolved" ? "incident.resolved" : "incident.update_posted", { type: "incident", id, name: before.data()?.title }, { status: v.status, notified: v.notify });
    revalidatePath("/dashboard", "layout");
    return incidentToApi(withId<Incident>(await ref.get()));
  }, 201);
}
