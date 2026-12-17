import { maintenanceToApi, type Maintenance } from "@systemvigil/core";
import { refs, withId } from "@systemvigil/db";
import { handleApi, notFound } from "@/lib/api";

/** GET /api/v1/maintenance/:id */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleApi(req, "read", async ({ orgId, pageId }) => {
    const snap = await refs.maintenances(orgId, pageId).doc(id).get();
    if (!snap.exists) throw notFound("Maintenance");
    return maintenanceToApi(withId<Maintenance>(snap));
  });
}
