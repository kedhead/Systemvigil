import { revalidatePath } from "next/cache";
import { apiComponentPatchSchema, componentToApi, type Component, type ComponentGroup } from "@systemvigil/core";
import { rebuildSummary, refs, withId } from "@systemvigil/db";
import { handleApi, jsonBody, notFound } from "@/lib/api";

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
    const { status } = apiComponentPatchSchema.parse(await jsonBody(req));
    const { c, groups } = await load(orgId, pageId, id);
    if (c.status !== status) {
      await refs.components(orgId, pageId).doc(id).update({ status });
      await rebuildSummary(orgId, pageId);
      await audit("component.status_changed", { type: "component", id, name: c.name }, { from: c.status, to: status });
      revalidatePath("/dashboard", "layout");
    }
    return componentToApi({ ...c, status }, groups);
  });
}
