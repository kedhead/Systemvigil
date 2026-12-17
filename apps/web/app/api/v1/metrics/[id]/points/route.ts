import { revalidatePath } from "next/cache";
import { apiMetricPointsSchema, pointProblem, type Metric } from "@systemvigil/core";
import { recordMetricPoints, refs, withId } from "@systemvigil/db";
import { ApiError, handleApi, jsonBody, metricToApi, notFound } from "@/lib/api";

/** POST /api/v1/metrics/:id/points  { "value": 42 } or { "points": [{ "value": 42, "timestamp": "…" }] } */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return handleApi(req, "write", async ({ orgId, pageId }) => {
    const body = apiMetricPointsSchema.parse(await jsonBody(req));
    const now = Date.now();
    const raw = "points" in body ? body.points : [body];
    const points = raw.map((p, i) => {
      const t = p.timestamp ? Date.parse(p.timestamp) : now;
      const problem = pointProblem(t, now);
      if (problem) throw new ApiError(422, "invalid_request", raw.length > 1 ? `points.${i}: ${problem}` : problem);
      return { t, v: p.value };
    });
    const ref = refs.metrics(orgId).doc(id);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.pageId !== pageId) throw notFound("Metric");
    if ((snap.data() as Metric).source.type !== "api") throw new ApiError(409, "conflict", "This metric is fed by an uptime check, so it doesn't take values from the API");
    await recordMetricPoints(orgId, id, points, now);
    revalidatePath("/s/[slug]", "page");
    return { accepted: points.length, metric: metricToApi(withId<Metric>(await ref.get()), now) };
  }, 201);
}
