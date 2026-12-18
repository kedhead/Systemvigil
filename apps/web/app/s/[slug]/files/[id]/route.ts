import { NextResponse, type NextRequest } from "next/server";
import { GATE_HEADER, gateHeaderOk, getAttachment, getUserContext, privateGate, readAttachment, resolveSlug } from "@systemvigil/db";
import { isImageType } from "@systemvigil/core";
import { getAuthUser } from "@/lib/session";

/**
 * Serve an attachment. Files posted on public incidents and maintenance are
 * public; files on internal items, or not posted yet, need a signed-in
 * member of the org. Deleting the attachment revokes every link to it.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const page = await resolveSlug(slug);
  if (!page) return new NextResponse("Not found", { status: 404 });
  // Private pages: only requests the proxy let through, and never cached.
  const gated = !!(await privateGate(slug.toLowerCase()));
  if (gated && !(await gateHeaderOk(page.pageId, req.headers.get(GATE_HEADER)))) return new NextResponse("Not found", { status: 404 });
  const a = await getAttachment(page.orgId, id);
  if (!a) return new NextResponse("Not found", { status: 404 });
  const isPublic = !!a.ref && !a.ref.internal;
  if (!isPublic) {
    const user = await getAuthUser();
    const ctx = user ? await getUserContext(user.uid) : null;
    if (!ctx || ctx.orgId !== page.orgId) return new NextResponse("Not found", { status: 404 });
  }
  const bytes = await readAttachment(a);
  const inline = isImageType(a.contentType) || a.contentType === "application/pdf";
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": a.contentType,
      "Content-Length": String(bytes.length),
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.name)}`,
      "Cache-Control": isPublic && !gated ? "public, max-age=300" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
