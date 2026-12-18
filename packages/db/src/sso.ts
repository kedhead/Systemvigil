/**
 * Single sign-on through Identity Platform multi-tenancy: one tenant per org,
 * holding that org's SAML or OIDC provider. SSO users live in the tenant, so a
 * customer's IdP can never sign in to an account outside its own org.
 */
import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import type { DecodedIdToken } from "firebase-admin/auth";
import {
  SSO_PROVIDER_ID,
  assertWithinLimit,
  emailDomain,
  entitlementsFor,
  hasFeature,
  ssoCoversEmail,
  ssoRecordName,
  ssoRequiredFor,
  ssoTxtMatches,
  type Member,
  type Org,
  type OrgSso,
  type Role,
  type SsoDomain,
  type SsoOidc,
  type SsoProtocol,
  type SsoSaml,
} from "@systemvigil/core";
import { adminAuth, firestore } from "./admin";
import { seatsUsed } from "./members";
import { refs } from "./refs";

// ---------- Identity Platform ----------

export interface SsoDirectory {
  createTenant(displayName: string): Promise<string>;
  setProvider(tenantId: string, protocol: SsoProtocol, cfg: { saml?: SsoSaml; oidc?: Omit<SsoOidc, "hasSecret">; clientSecret?: string; enabled: boolean; spEntityId: string; callbackUrl: string }): Promise<void>;
  removeProvider(tenantId: string, protocol: SsoProtocol): Promise<void>;
}

const emulated = () => !!process.env.FIREBASE_AUTH_EMULATOR_HOST;

export const identityPlatform: SsoDirectory = {
  async createTenant(displayName) {
    const t = await adminAuth().tenantManager().createTenant({ displayName, emailSignInConfig: { enabled: false } });
    return t.tenantId;
  },
  async setProvider(tenantId, protocol, cfg) {
    // The Auth emulator has tenants but no SAML/OIDC provider configs; its sign-in popup fakes the IdP.
    if (emulated()) return;
    const auth = adminAuth().tenantManager().authForTenant(tenantId);
    const providerId = SSO_PROVIDER_ID[protocol];
    const exists = await auth.getProviderConfig(providerId).then(() => true, () => false);
    if (protocol === "saml") {
      const body = {
        displayName: "Company SSO", enabled: cfg.enabled,
        idpEntityId: cfg.saml!.idpEntityId, ssoURL: cfg.saml!.ssoUrl, x509Certificates: cfg.saml!.certificates,
        rpEntityId: cfg.spEntityId, callbackURL: cfg.callbackUrl,
      };
      if (exists) await auth.updateProviderConfig(providerId, body);
      else await auth.createProviderConfig({ providerId, ...body });
    } else {
      const body = {
        displayName: "Company SSO", enabled: cfg.enabled, clientId: cfg.oidc!.clientId, issuer: cfg.oidc!.issuer,
        ...(cfg.clientSecret ? { clientSecret: cfg.clientSecret, responseType: { code: true, idToken: false } } : {}),
      };
      if (exists) await auth.updateProviderConfig(providerId, body);
      else await auth.createProviderConfig({ providerId, ...body });
    }
  },
  async removeProvider(tenantId, protocol) {
    if (emulated()) return;
    await adminAuth().tenantManager().authForTenant(tenantId).deleteProviderConfig(SSO_PROVIDER_ID[protocol]).catch(() => {});
  },
};

let directory: SsoDirectory = identityPlatform;
export const setSsoDirectory = (d: SsoDirectory) => (directory = d);

/** The Firebase auth domain the IdP posts back to (also the SAML ACS host). */
export function authDomain(): string {
  const cfg = JSON.parse(process.env.NEXT_PUBLIC_FIREBASE_CONFIG || "{}") as { authDomain?: string };
  // Same-origin sign-in serves Firebase's handler from our own host (see next.config.ts).
  if (process.env.NEXT_PUBLIC_AUTH_SAME_ORIGIN === "1" && process.env.APP_URL) return new URL(process.env.APP_URL).host;
  return process.env.SSO_AUTH_DOMAIN || cfg.authDomain || `${process.env.FIREBASE_PROJECT_ID ?? "systemvigil-61416"}.firebaseapp.com`;
}

// ---------- Org settings ----------

async function loadOrg(orgId: string) {
  return (await refs.org(orgId).get()).data() as Org | undefined;
}

async function ensureTenant(orgId: string, org: Org | undefined): Promise<string> {
  if (org?.sso?.tenantId) return org.sso.tenantId;
  const tenantId = await directory.createTenant(`sv-${orgId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12).toLowerCase() || "org"}`).catch((e) => {
    console.error("[sso] createTenant", e);
    throw new Error("Single sign-on isn't available yet: the server's Identity Platform setup isn't finished. Contact support.");
  });
  await refs.ssoTenant(tenantId).set({ orgId, createdAt: Date.now() });
  return tenantId;
}

export async function saveSsoProvider(
  orgId: string,
  input: { protocol: "saml"; saml: SsoSaml } | { protocol: "oidc"; oidc: Omit<SsoOidc, "hasSecret">; clientSecret?: string },
  now = Date.now(),
): Promise<OrgSso> {
  const org = await loadOrg(orgId);
  if (!hasFeature(entitlementsFor(org, now), "sso")) throw new Error("Single sign-on is part of the Business plan");
  const prev = org?.sso ?? null;
  const tenantId = await ensureTenant(orgId, org);
  const hadSecret = prev?.protocol === "oidc" && !!prev.oidc?.hasSecret;
  const clientSecret = input.protocol === "oidc" ? input.clientSecret : undefined;
  if (input.protocol === "oidc" && !clientSecret && !hadSecret) throw new Error("Enter the client secret");
  const enabled = prev?.enabled ?? false;
  await directory.setProvider(tenantId, input.protocol, {
    ...(input.protocol === "saml" ? { saml: input.saml } : { oidc: input.oidc, clientSecret }),
    enabled, spEntityId: `systemvigil-${tenantId}`, callbackUrl: `https://${authDomain()}/__/auth/handler`,
  });
  if (prev && prev.protocol !== input.protocol) await directory.removeProvider(tenantId, prev.protocol);
  const next: OrgSso = {
    tenantId, protocol: input.protocol, enabled,
    saml: input.protocol === "saml" ? input.saml : null,
    oidc: input.protocol === "oidc" ? { ...input.oidc, hasSecret: !!clientSecret || hadSecret } : null,
    enforce: prev?.enforce ?? false, domains: prev?.domains ?? [], updatedAt: now,
  };
  await refs.org(orgId).update({ sso: next });
  return next;
}

/** Turn SSO sign-in on or off, and whether members must use it. */
export async function setSsoState(orgId: string, state: { enabled: boolean; enforce: boolean }, now = Date.now()): Promise<OrgSso> {
  const org = await loadOrg(orgId);
  const sso = org?.sso;
  if (!sso || !(sso.saml || sso.oidc)) throw new Error("Set up your identity provider first");
  if (state.enabled && !hasFeature(entitlementsFor(org, now), "sso")) throw new Error("Single sign-on is part of the Business plan");
  if (state.enabled && !sso.domains.some((d) => d.verified)) throw new Error("Verify at least one email domain first, so we know whose sign-ins go to your SSO");
  if (sso.enabled !== state.enabled) {
    await directory.setProvider(sso.tenantId, sso.protocol, {
      ...(sso.protocol === "saml" ? { saml: sso.saml! } : { oidc: sso.oidc! }),
      enabled: state.enabled, spEntityId: `systemvigil-${sso.tenantId}`, callbackUrl: `https://${authDomain()}/__/auth/handler`,
    });
  }
  const next = { ...sso, enabled: state.enabled, enforce: state.enabled && state.enforce, updatedAt: now };
  await refs.org(orgId).update({ sso: next });
  return next;
}

// ---------- Email domains ----------

export async function addSsoDomain(orgId: string, domain: string, now = Date.now()): Promise<SsoDomain> {
  const org = await loadOrg(orgId);
  if (!hasFeature(entitlementsFor(org, now), "sso")) throw new Error("Single sign-on is part of the Business plan");
  const claim = (await refs.ssoDomain(domain).get()).data() as { orgId: string } | undefined;
  if (claim && claim.orgId !== orgId) throw new Error(`${domain} is already verified by another organization`);
  const sso = org?.sso;
  if (!sso) throw new Error("Set up your identity provider first");
  if (sso.domains.some((d) => d.domain === domain)) throw new Error(`${domain} is already on the list`);
  if (sso.domains.length >= 20) throw new Error("Up to 20 domains");
  const d: SsoDomain = { domain, token: randomBytes(12).toString("hex"), verified: false, verifiedAt: null };
  await refs.org(orgId).update({ "sso.domains": [...sso.domains, d] });
  return d;
}

async function txtOk(d: SsoDomain) {
  try {
    return ssoTxtMatches(await resolveTxt(ssoRecordName(d.domain)), d.token);
  } catch {
    return false;
  }
}

/** Look for each unverified domain's TXT record; claim the ones found. */
export async function checkSsoDomains(orgId: string, now = Date.now()): Promise<SsoDomain[]> {
  const sso = (await loadOrg(orgId))?.sso;
  if (!sso) return [];
  const found = new Set<string>();
  for (const d of sso.domains) if (!d.verified && (await txtOk(d))) found.add(d.domain);
  if (!found.size) return sso.domains;
  return firestore().runTransaction(async (tx) => {
    const orgRef = refs.org(orgId);
    const cur = ((await tx.get(orgRef)).data() as Org).sso!;
    const claims = await Promise.all([...found].map(async (dom) => [dom, (await tx.get(refs.ssoDomain(dom))).data() as { orgId: string } | undefined] as const));
    const taken = new Set(claims.filter(([, c]) => c && c.orgId !== orgId).map(([dom]) => dom));
    const domains = cur.domains.map((d) => (found.has(d.domain) && !taken.has(d.domain) ? { ...d, verified: true, verifiedAt: now } : d));
    for (const [dom] of claims) if (!taken.has(dom)) tx.set(refs.ssoDomain(dom), { orgId, verifiedAt: now });
    tx.update(orgRef, { "sso.domains": domains });
    return domains;
  });
}

export async function removeSsoDomain(orgId: string, domain: string) {
  await firestore().runTransaction(async (tx) => {
    const orgRef = refs.org(orgId);
    const sso = ((await tx.get(orgRef)).data() as Org).sso;
    if (!sso) return;
    const claim = await tx.get(refs.ssoDomain(domain));
    const domains = sso.domains.filter((d) => d.domain !== domain);
    const stillVerified = domains.some((d) => d.verified);
    if (claim.exists && claim.data()!.orgId === orgId) tx.delete(claim.ref);
    tx.update(orgRef, { "sso.domains": domains, ...(stillVerified ? {} : { "sso.enabled": false, "sso.enforce": false }) });
  });
}

// ---------- Signing in ----------

export interface SsoTarget {
  tenantId: string;
  providerId: string;
  protocol: SsoProtocol;
  orgName: string;
}

/** Where an address signs in with SSO, if its domain belongs to an org with SSO switched on. */
export async function ssoForEmail(email: string, now = Date.now()): Promise<SsoTarget | null> {
  const claim = (await refs.ssoDomain(emailDomain(email)).get()).data() as { orgId: string } | undefined;
  if (!claim) return null;
  const org = await loadOrg(claim.orgId);
  const sso = org?.sso;
  if (!sso?.enabled || !hasFeature(entitlementsFor(org, now), "sso") || !ssoCoversEmail(sso, email)) return null;
  return { tenantId: sso.tenantId, providerId: SSO_PROVIDER_ID[sso.protocol], protocol: sso.protocol, orgName: org!.name };
}

/** Which tenant a token claims to be from. Only picks the verifier; the verifier then checks it. */
function claimedTenant(token: string): string | undefined {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString()) as { firebase?: { tenant?: unknown } };
    const t = payload.firebase?.tenant;
    return typeof t === "string" && /^[A-Za-z0-9-]{1,64}$/.test(t) ? t : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Verify an ID token or session cookie from either the main user pool or an
 * org's SSO tenant. The tenant-aware verifier rejects a token whose tenant
 * claim doesn't match, so a forged claim can't switch pools.
 */
export async function verifyAuth(token: string, kind: "id" | "session", checkRevoked = true): Promise<DecodedIdToken> {
  const tenant = claimedTenant(token);
  const auth = tenant ? adminAuth().tenantManager().authForTenant(tenant) : adminAuth();
  const decoded = kind === "id" ? await auth.verifyIdToken(token, checkRevoked) : await auth.verifySessionCookie(token, checkRevoked);
  if ((decoded.firebase.tenant ?? undefined) !== tenant) throw new Error("Token tenant mismatch");
  return decoded;
}

export async function createSession(idToken: string, tenant: string | undefined, expiresIn: number): Promise<string> {
  const auth = tenant ? adminAuth().tenantManager().authForTenant(tenant) : adminAuth();
  return auth.createSessionCookie(idToken, { expiresIn });
}

export class SsoError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "SsoError";
  }
}

/**
 * Called when a session starts. SSO sign-ins join their org on first use
 * (as members, within the seat limit); password and Google sign-ins are
 * turned away when the org requires SSO for that person.
 */
export async function admitSignIn(decoded: DecodedIdToken, now = Date.now()): Promise<void> {
  const email = (decoded.email ?? "").toLowerCase();
  const tenant = decoded.firebase.tenant;
  if (tenant) {
    const t = (await refs.ssoTenant(tenant).get()).data() as { orgId: string } | undefined;
    if (!t) throw new SsoError("This sign-in isn't linked to an organization.");
    const org = await loadOrg(t.orgId);
    const sso = org?.sso;
    if (!sso?.enabled || !hasFeature(entitlementsFor(org, now), "sso")) throw new SsoError("Single sign-on is switched off for your organization.");
    if (!email || !ssoCoversEmail(sso, email)) throw new SsoError(`Your identity provider sent ${email || "no email address"}, which isn't on one of ${org!.name}'s verified domains.`);
    await firestore().runTransaction(async (tx) => {
      const memberRef = refs.members(t.orgId).doc(decoded.uid);
      const [u, m] = await Promise.all([tx.get(refs.user(decoded.uid)), tx.get(memberRef)]);
      if (m.exists && u.exists) return;
      if (!m.exists) {
        assertWithinLimit(entitlementsFor(org, now), "members", await seatsUsed(t.orgId, now, email));
        tx.set(memberRef, { uid: decoded.uid, email, role: "member" as Role, sso: true, createdAt: now } satisfies Member & { sso: boolean });
      }
      tx.set(refs.user(decoded.uid), { orgId: t.orgId, email, sso: true, createdAt: now }, { merge: true });
    });
    return;
  }
  const orgId = (await refs.user(decoded.uid).get()).data()?.orgId as string | undefined;
  if (!orgId) return;
  const [org, member] = await Promise.all([loadOrg(orgId), refs.members(orgId).doc(decoded.uid).get()]);
  const role = (member.data() as Member | undefined)?.role;
  if (role && ssoRequiredFor(org?.sso, role, email)) throw new SsoError(`${org!.name} requires single sign-on. Use "Sign in with SSO".`);
}

/** For an existing session: does this org now require SSO from this (non-SSO) user? */
export async function ssoNowRequired(orgId: string, role: string, email: string, viaSso: boolean): Promise<boolean> {
  if (viaSso) return false;
  const org = await loadOrg(orgId);
  // After a downgrade SSO sign-in is off, so "require SSO" must not lock people out.
  if (!hasFeature(entitlementsFor(org), "sso")) return false;
  return ssoRequiredFor(org?.sso, role, email);
}
