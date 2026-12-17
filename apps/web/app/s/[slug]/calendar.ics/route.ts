import { hasFeature, renderIcs } from "@systemvigil/core";
import { getEntitlements, publicPageUrl } from "@systemvigil/db";
import { FEED_CACHE, feedContext, notFoundText } from "@/lib/feeds";

/** Maintenance windows as a calendar people can subscribe to (Pro and up). */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const ctx = await feedContext((await params).slug);
  if (!ctx) return notFoundText();
  if (!hasFeature(await getEntitlements(ctx.orgId), "ical")) {
    return new Response("This status page doesn't publish a calendar.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  const url = publicPageUrl(ctx.summary.page.slug, "/calendar.ics", ctx.summary.page.host);
  const body = renderIcs({ ...ctx.meta, feedUrl: url, host: new URL(url).host }, ctx.items);
  return new Response(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="${ctx.summary.page.slug}-maintenance.ics"`,
      "cache-control": FEED_CACHE,
    },
  });
}
