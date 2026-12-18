import { NextResponse, type NextRequest } from "next/server";
import { PlanLimitError } from "@systemvigil/core";
import { SsoError, admitSignIn, createSession, verifyAuth } from "@systemvigil/db";
import { SESSION_COOKIE } from "@/lib/session";

const MAX_AGE_MS = 5 * 24 * 60 * 60 * 1000;

export async function POST(req: NextRequest) {
  const { idToken } = (await req.json().catch(() => ({}))) as { idToken?: string };
  if (!idToken) return NextResponse.json({ error: "Missing token" }, { status: 400 });
  try {
    // Main user pool or an org's SSO tenant.
    const decoded = await verifyAuth(idToken, "id");
    // Only mint a session from a recent sign-in.
    if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
      return NextResponse.json({ error: "Recent sign-in required" }, { status: 401 });
    }
    // SSO sign-ins join their org; password sign-ins may be turned away if the org requires SSO.
    await admitSignIn(decoded);
    const cookie = await createSession(idToken, decoded.firebase.tenant, MAX_AGE_MS);
    const res = NextResponse.json({ ok: true });
    res.cookies.set(SESSION_COOKIE, cookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MAX_AGE_MS / 1000,
    });
    return res;
  } catch (e) {
    if (e instanceof SsoError || e instanceof PlanLimitError) return NextResponse.json({ error: e.message }, { status: 403 });
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  }
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
