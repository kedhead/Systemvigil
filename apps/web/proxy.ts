import { NextResponse, type NextRequest } from "next/server";
import { slugForDomain } from "@systemvigil/db";

/**
 * Host-based routing for status pages:
 *  - `acme.<STATUS_ROOT_DOMAIN>` serves /s/acme
 *  - a customer's live custom domain (status.acme.com) serves its page
 * Paths keep their tail: status.acme.com/incidents/x -> /s/acme/incidents/x.
 */
function appHost(): string | null {
  try {
    return new URL(process.env.APP_URL ?? "").host.toLowerCase();
  } catch {
    return null;
  }
}

function isOurHost(host: string): boolean {
  return (
    host === appHost() ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host.endsWith(".hosted.app") ||
    host.endsWith(".run.app") ||
    host.endsWith(".web.app") ||
    host.endsWith(".firebaseapp.com")
  );
}

function rewriteTo(req: NextRequest, slug: string) {
  const url = req.nextUrl.clone();
  url.pathname = `/s/${slug}${req.nextUrl.pathname === "/" ? "" : req.nextUrl.pathname}`;
  return NextResponse.rewrite(url);
}

export async function proxy(req: NextRequest) {
  const hostHeader = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  const host = hostHeader.split(",")[0]!.trim().split(":")[0]!.toLowerCase();
  if (!host || isOurHost(host)) return NextResponse.next();

  const root = process.env.STATUS_ROOT_DOMAIN?.toLowerCase();
  if (root && host.endsWith(`.${root}`)) {
    if (req.nextUrl.pathname.startsWith("/s/")) return NextResponse.next();
    const slug = host.slice(0, -(root.length + 1));
    if (!slug || slug.includes(".") || slug === "www" || slug === "app") return NextResponse.next();
    return rewriteTo(req, slug);
  }
  if (root && host === root) return NextResponse.next();

  // Anything else is a candidate custom domain.
  const slug = await slugForDomain(host).catch((e) => {
    console.error("[proxy] domain lookup", host, e);
    return null;
  });
  if (slug) {
    const m = /^\/s\/([^/]+)/.exec(req.nextUrl.pathname);
    // The page's own /s/<slug>/… links work as they are; other pages don't show under this domain.
    if (m) return m[1]!.toLowerCase() === slug ? NextResponse.next() : new NextResponse("Not found", { status: 404 });
    return rewriteTo(req, slug);
  }
  return new NextResponse("This domain isn't connected to a status page yet.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export const config = {
  matcher: ["/((?!_next/|api/|favicon.ico|embed/).*)"],
};
