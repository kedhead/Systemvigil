import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError } from "zod";
import { adminAuth, getUserContext, type Session } from "@systemvigil/db";

/**
 * Auth for the mobile app's JSON API: `Authorization: Bearer <Firebase ID token>`.
 * Same accounts and org membership as the web session cookie.
 */
export async function appSession(req: NextRequest): Promise<Session | NextResponse> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  let uid: string;
  let email: string;
  try {
    const decoded = await adminAuth().verifyIdToken(token, true);
    uid = decoded.uid;
    email = decoded.email ?? "";
  } catch {
    return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  }
  const ctx = await getUserContext(uid);
  if (!ctx) return NextResponse.json({ error: "Finish setting up your account on the web first", code: "no_org" }, { status: 403 });
  return { uid, email, ...ctx };
}

/** Run a handler with the app session; turns errors into JSON. */
export async function withApp(req: NextRequest, fn: (s: Session) => Promise<unknown>): Promise<NextResponse> {
  const s = await appSession(req);
  if (s instanceof NextResponse) return s;
  try {
    const out = await fn(s);
    return out instanceof NextResponse ? out : NextResponse.json(out ?? { ok: true });
  } catch (e) {
    if (e instanceof ZodError) return NextResponse.json({ error: e.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    const message = e instanceof Error ? e.message : "Something went wrong";
    const status = /not found/i.test(message) ? 404 : 500;
    if (status === 500) console.error("[api/app]", e);
    return NextResponse.json({ error: message }, { status });
  }
}

export async function body(req: NextRequest): Promise<unknown> {
  return req.json().catch(() => ({}));
}
