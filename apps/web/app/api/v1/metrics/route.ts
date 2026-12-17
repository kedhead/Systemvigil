import { listMetrics } from "@systemvigil/db";
import { handleApi, metricToApi } from "@/lib/api";

/** GET /api/v1/metrics */
export function GET(req: Request) {
  return handleApi(req, "read", async ({ orgId, pageId }) => (await listMetrics(orgId, pageId)).map((m) => metricToApi(m)));
}
