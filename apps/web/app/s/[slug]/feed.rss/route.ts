import { renderRss } from "@systemvigil/core";
import { publicPageUrl } from "@systemvigil/db";
import { FEED_CACHE, feedContext, notFoundText } from "@/lib/feeds";

export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const ctx = await feedContext((await params).slug);
  if (!ctx) return notFoundText();
  const body = renderRss({ ...ctx.meta, feedUrl: publicPageUrl(ctx.summary.page.slug, "/feed.rss", ctx.summary.page.host) }, ctx.items);
  return new Response(body, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": FEED_CACHE } });
}
