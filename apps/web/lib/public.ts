import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { GATE_HEADER, gateHeaderOk, getSummaryBySlug } from "@systemvigil/db";

/**
 * A status page's summary. Private pages only render when the proxy let the
 * request through (it adds a signed header); anything else gets a 404.
 */
export const loadPublic = cache(async (slug: string) => {
  const res = await getSummaryBySlug(slug.toLowerCase());
  if (!res) notFound();
  if (res.summary.page.private && !(await gateHeaderOk(res.pageId, (await headers()).get(GATE_HEADER)))) notFound();
  return res;
});

/** For route handlers outside the gate (embeds, public API): private pages don't exist there. */
export async function loadListed(slug: string) {
  const res = await getSummaryBySlug(slug.toLowerCase());
  return res && !res.summary.page.private ? res : null;
}
