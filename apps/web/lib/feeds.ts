import "server-only";
import { getSummaryBySlug, loadFeedItems, publicPageUrl } from "@systemvigil/db";

export const FEED_CACHE = "public, max-age=60, s-maxage=60, stale-while-revalidate=300";

export async function feedContext(slug: string) {
  const res = await getSummaryBySlug(slug.toLowerCase());
  if (!res || res.summary.page.private) return null;
  const host = res.summary.page.host ?? null;
  const items = await loadFeedItems(res.orgId, res.pageId, res.summary.page.slug, Date.now(), host);
  const pageUrl = publicPageUrl(res.summary.page.slug, "", host);
  return {
    ...res,
    items,
    meta: { pageName: res.summary.page.name, pageUrl, updatedAt: Math.max(res.summary.updatedAt, items[0]?.updatedAt ?? 0) },
  };
}

export const notFoundText = () => new Response("Status page not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
