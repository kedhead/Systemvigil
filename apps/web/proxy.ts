import { NextResponse, type NextRequest } from "next/server";

/**
 * Host-based routing for status pages: `acme.<STATUS_ROOT_DOMAIN>` serves
 * /s/acme. Custom customer domains (MVP) will map here too.
 */
export function proxy(req: NextRequest) {
  const root = process.env.STATUS_ROOT_DOMAIN;
  if (!root) return NextResponse.next();
  const host = (req.headers.get("host") ?? "").split(":")[0]!.toLowerCase();
  if (!host.endsWith(`.${root}`)) return NextResponse.next();
  const slug = host.slice(0, -(root.length + 1));
  if (!slug || slug.includes(".") || slug === "www" || slug === "app") return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = `/s/${slug}${req.nextUrl.pathname === "/" ? "" : req.nextUrl.pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/|api/|favicon.ico|s/|embed/).*)"],
};
