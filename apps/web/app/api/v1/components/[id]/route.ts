import { revalidatePath } from "next/cache";
import { apiComponentPatchSchema, applyStatus, componentToApi, type Component, type ComponentGroup } from "@systemvigil/core";
import { rebuildSummary, refs, setManualStatus, withId } from "@systemvigil/db";
import { ApiError, handleApi, jsonBody, notFound } from "@/lib/api";

type Params = { params: Promise<{ id: string }> };

async function load(orgId: string, pageId: string, id: string) {
  const snap = await refs.components(orgId, pageId).doc(id).get();
  if (!snap.exists) throw notFound("Component");
  const groups = (await refs.groups(orgId, pageId).get()).docs.map((d) => withId<ComponentGroup>(d));
  return { c: withId<Component>(snap), groups };
}

/** GET /api/v1/components/:id */
export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  return handleApi(req, "read", async ({ orgId, pageId }) => {
    const { c, groups } = await load(orgId, pageId, id);
    return componentToApi(c, groups);
  });
}

/** PATCH /api/v1/components/:id  { "status": "degraded" } */
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  return handleApi(req, "write", async ({ orgId, pageId, audit }) => {
    const { status, location_id } = apiComponentPatchSchema.parse(await jsonBody(req));
    const { c, groups } = await load(orgId, pageId, id);
    if (location_id && !(c.locationIds ?? []).includes(location_id)) throw new ApiError(422, "invalid_request", "This component doesn't run in that location");
    const from = location_id ? c.locationStatus?.[location_id] ?? "operational" : c.status;
    const next = { ...c, ...applyStatus(c, status, location_id ? [location_id] : undefined) };
    if (from !== status || next.status !== c.status) {
      await setManualStatus(orgId, pageId, id, status, location_id ?? null);
      await rebuildSummary(orgId, pageId);
      await audit("component.status_changed", { type: "component", id, name: c.name }, { from, to: status, ...(location_id ? { location: location_id } : {}) });
      revalidatePath("/dashboard", "layout");
    }
    return componentToApi(next, groups);
  });
}
