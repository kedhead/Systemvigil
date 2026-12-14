import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { adminAuth, getUserContext, type Session } from "@systemvigil/db";

export const SESSION_COOKIE = "__session";

/** The signed-in user, plus their org if they've finished onboarding. */
export async function getAuthUser(): Promise<{ uid: string; email: string } | null> {
  const jar = await cookies();
  const cookie = jar.get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  try {
    const decoded = await adminAuth().verifySessionCookie(cookie, true);
    return { uid: decoded.uid, email: decoded.email ?? "" };
  } catch {
    return null;
  }
}

export async function requireSession(): Promise<Session> {
  const user = await getAuthUser();
  if (!user) redirect("/login");
  const ctx = await getUserContext(user.uid);
  if (!ctx) redirect("/onboarding");
  return { ...user, ...ctx };
}

/** For server actions that change org data: owners and admins only. */
export async function requireEditor(): Promise<Session> {
  const s = await requireSession();
  if (s.role === "member") throw new Error("You don't have permission to do that");
  return s;
}
