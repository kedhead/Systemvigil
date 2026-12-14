import { NextResponse, type NextRequest } from "next/server";
import { resolveSlug, unsubscribe } from "@systemvigil/db";

/** RFC 8058 one-click unsubscribe target for the List-Unsubscribe header. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const id = req.nextUrl.searchParams.get("id") ?? "";
  const t = req.nextUrl.searchParams.get("t") ?? "";
  const page = await resolveSlug(slug);
  if (page) await unsubscribe(page.orgId, page.pageId, id, t);
  return NextResponse.json({ ok: true });
}
