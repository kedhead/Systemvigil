"use client";
import { OAuthProvider, SAMLAuthProvider, signInWithPopup, signInWithRedirect, type UserCredential } from "firebase/auth";
import { clientAuth } from "./firebase-client";

export type SsoTargetLite = { tenantId: string; providerId: string; protocol: "saml" | "oidc" };
export const SSO_TENANT_KEY = "sv-sso-tenant";

/** Sign in through an org's SAML/OIDC provider (inside its Identity Platform tenant). */
export async function ssoSignIn(t: SsoTargetLite, loginHint?: string): Promise<UserCredential> {
  const auth = clientAuth();
  auth.tenantId = t.tenantId;
  const provider = t.protocol === "saml" ? new SAMLAuthProvider(t.providerId) : new OAuthProvider(t.providerId);
  if (loginHint && provider instanceof OAuthProvider) provider.setCustomParameters({ login_hint: loginHint });
  try {
    return await signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string })?.code ?? "";
    if (code.includes("popup-blocked") || code.includes("operation-not-supported")) {
      // Comes back to the page, which finishes it with getRedirectResult (tenant kept in sessionStorage).
      sessionStorage.setItem(SSO_TENANT_KEY, t.tenantId);
      await signInWithRedirect(auth, provider);
    }
    auth.tenantId = null;
    throw e;
  }
}
