import { NextResponse, type NextRequest } from "next/server";
import { isOpenPrivatePath } from "@systemvigil/core";
import {
  GATE_HEADER,
  gateHeaderValue,
  privateGate,
  readViewer,
  sessionIsMember,
  appUrl,
  domainRoute,
  viewerAllowed,
  viewerCookieName,
} from "@systemvigil/db";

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

/** Serve /s/<slug><rest>, applying the private-page gate. */
async function serve(req: NextRequest, slug: string, rest: string, rewrite: boolean): Promise<NextResponse> {
  const headers = new Headers(req.headers);
  headers.delete(GATE_HEADER); // only we set it
  let gate;
  try {
    gate = await privateGate(slug.toLowerCase());
  } catch (e) {
    // Can't tell whether the page is private: fail closed.
    console.error("[proxy] gate lookup", slug, e);
    return new NextResponse("Status page temporarily unavailable", { status: 503 });
  }
  const to = (base: "s" | "p", path: string) => {
    const url = req.nextUrl.clone();
    url.pathname = `/${base}/${slug}${path}`;
    return url;
  };
  if (!gate) {
    return rewrite ? NextResponse.rewrite(to("s", rest), { request: { headers } }) : NextResponse.next({ request: { headers } });
  }

  headers.set(GATE_HEADER, await gateHeaderValue(gate.pageId));
  const open = isOpenPrivatePath(rest);
  let allowed = open;
  if (!allowed) {
    const email = await readViewer(gate.pageId, req.cookies.get(viewerCookieName(gate.pageId))?.value);
    allowed = (!!email && (await viewerAllowed(gate, email))) || (await sessionIsMember(gate, req.cookies.get("__session")?.value));
  }
  let res: NextResponse;
  if (allowed) {
    // Gated pages render per request from the /p copy, so nothing private is cached.
    res = NextResponse.rewrite(to(open ? "s" : "p", rest), { request: { headers } });
  } else if (/\.(rss|atom|ics|svg|json)$|^\/files\//.test(rest)) {
    res = new NextResponse("Not found", { status: 404 });
  } else {
    res = NextResponse.rewrite(to("s", "/access"), { request: { headers } });
  }
  res.headers.set("cache-control", "private, no-store");
  res.headers.set("x-robots-tag", "noindex");
  return res;
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // The private copies are only reachable through serve().
  if (path === "/p" || path.startsWith("/p/")) return new NextResponse("Not found", { status: 404 });
  const own = /^\/s\/([^/]+)(\/.*)?$/.exec(path);

  const hostHeader = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
  const host = hostHeader.split(",")[0]!.trim().split(":")[0]!.toLowerCase();
  const tail = path === "/" ? "" : path;
  if (!host || isOurHost(host)) return own ? serve(req, own[1]!, own[2] ?? "", false) : NextResponse.next();

  const root = process.env.STATUS_ROOT_DOMAIN?.toLowerCase();
  if (root && host.endsWith(`.${root}`)) {
    if (own) return serve(req, own[1]!, own[2] ?? "", false);
    const slug = host.slice(0, -(root.length + 1));
    if (!slug || slug.includes(".") || slug === "www" || slug === "app") return NextResponse.next();
    return serve(req, slug, tail, true);
  }
  if (root && host === root) return own ? serve(req, own[1]!, own[2] ?? "", false) : NextResponse.next();

  // Anything else is a candidate custom domain.
  const route = await domainRoute(host).catch((e) => {
    console.error("[proxy] domain lookup", host, e);
    return null;
  });
  // The plan no longer includes custom domains: send visitors to the page's app address.
  if (route && !route.live) {
    const rest = own ? (own[1]!.toLowerCase() === route.slug ? own[2] ?? "" : null) : tail;
    if (rest === null) return new NextResponse("Not found", { status: 404 });
    return NextResponse.redirect(appUrl(`/s/${route.slug}${rest}${req.nextUrl.search}`), 302);
  }
  const slug = route?.slug;
  if (slug) {
    // The page's own /s/<slug>/… links work as they are; other pages don't show under this domain.
    if (own) return own[1]!.toLowerCase() === slug ? serve(req, own[1]!, own[2] ?? "", false) : new NextResponse("Not found", { status: 404 });
    return serve(req, slug, tail, true);
  }
  return new NextResponse("This domain isn't connected to a status page yet.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export const config = {
  matcher: ["/((?!_next/|api/|favicon.ico|embed/).*)"],
};
