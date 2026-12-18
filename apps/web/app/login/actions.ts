"use server";
import { ssoForEmail } from "@systemvigil/db";

/** Which SSO an address signs in with (only reveals orgs that switched SSO on for verified domains). */
export async function findSso(email: string): Promise<{ tenantId: string; providerId: string; protocol: "saml" | "oidc"; orgName: string } | { error: string }> {
  const e = String(email).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return { error: "Enter your work email" };
  const t = await ssoForEmail(e);
  return t ?? { error: "Single sign-on isn't set up for that email domain. Sign in with your password or Google instead." };
}
