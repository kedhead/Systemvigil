import { renderBadgeSvg, type ComponentStatus } from "@systemvigil/core";
import { getSummaryBySlug } from "@systemvigil/db";

/**
 * Embeddable status badge. Query: ?label=API&component=<id>&style=square
 * Without component it shows the whole page's status.
 */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const url = new URL(req.url);
  const res = await getSummaryBySlug((await params).slug.toLowerCase());
  if (!res || res.summary.page.private) return new Response("Not found", { status: 404 });
  const componentId = url.searchParams.get("component");
  const comp = componentId ? res.summary.components.find((c) => c.id === componentId) : null;
  const status: ComponentStatus = comp?.status ?? res.summary.overall;
  const svg = renderBadgeSvg(status, {
    label: url.searchParams.get("label") ?? (comp ? comp.name : "status"),
    style: url.searchParams.get("style") === "square" ? "square" : "flat",
  });
  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      // Short cache: READMEs and image proxies (GitHub camo) refetch often.
      "cache-control": "public, max-age=30, s-maxage=30, stale-while-revalidate=60",
      "access-control-allow-origin": "*",
    },
  });
}
