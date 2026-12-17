import { locationToApi } from "@systemvigil/core";
import { listLocations } from "@systemvigil/db";
import { handleApi } from "@/lib/api";

/** GET /api/v1/locations */
export function GET(req: Request) {
  return handleApi(req, "read", async ({ orgId, pageId }) => (await listLocations(orgId, pageId)).map(locationToApi));
}
