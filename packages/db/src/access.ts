/**
 * Private status pages: viewer sessions (signed cookies), emailed sign-in
 * links, and the per-request gate used by the web proxy.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  VIEWER_LINK_TTL_MS,
  VIEWER_LINKS_PER_PAGE_PER_HOUR,
  VIEWER_SESSION_DAYS,
  SSO_PROVIDER_ID,
  emailDomain,
  activeHost,
  customFrom,
  emailAllowed,
  entitlementsFor,
  hasFeature,
  type Org,
  type Page,
  type PageAccess,
} from "@systemvigil/core";
import { adminAuth, firestore } from "./admin";
import { getMailer, renderEmail } from "./email";
import { publicPageUrl } from "./feeds";
import { refs, withId } from "./refs";
import { verifyAuth } from "./sso";
import { rebuildSummary } from "./summary";

// ---------- Server secrets (no manual setup: made on first use) ----------

const secrets = new Map<string, Promise<Buffer>>();

/** A random 32-byte secret kept in Firestore (clients can't read it). Same value on every instance. */
export function serverSecret(name: string): Promise<Buffer> {
  let p = secrets.get(name);
  if (!p) {
    p = firestore()
      .runTransaction(async (tx) => {
        const ref = refs.serverSecret(name);
        const snap = await tx.get(ref);
        const have = snap.data()?.value as string | undefined;
        if (have) return Buffer.from(have, "base64");
        const v = randomBytes(32);
        tx.set(ref, { value: v.toString("base64"), createdAt: Date.now() });
        return v;
      })
      .catch((e) => {
        secrets.delete(name);
        throw e;
      });
    secrets.set(name, p);
  }
  return p;
}

const b64u = (b: Buffer) => b.toString("base64url");
const safeEq = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

// ---------- Gate info, cached briefly for the proxy ----------

export interface PageGate {
  orgId: string;
  pageId: string;
  slug: string;
  access: PageAccess;
  /** The org's verified SSO domains while SSO is on: their people are allowed viewers too. */
  ssoDomains: string[];
  /** SSO tenant, for "Sign in with SSO" on the access page. */
  sso: { tenantId: string; providerId: string; protocol: "saml" | "oidc" } | null;
}

const GATE_TTL_MS = 30_000;
const gateCache = new Map<string, { at: number; gate: PageGate | null }>();

/** Who may see a page, by slug. null = no such page or it's public. */
export async function privateGate(slug: string, now = Date.now()): Promise<PageGate | null> {
  const hit = gateCache.get(slug);
  if (hit && now - hit.at < GATE_TTL_MS) return hit.gate;
  const s = await refs.slug(slug).get();
  let gate: PageGate | null = null;
  if (s.exists) {
    const { orgId, pageId } = s.data() as { orgId: string; pageId: string };
    const page = (await refs.page(orgId, pageId).get()).data() as Page | undefined;
    if (page?.access?.private) {
      const org = (await refs.org(orgId).get()).data() as Org | undefined;
      const sso = org?.sso?.enabled && hasFeature(entitlementsFor(org, now), "sso") ? org.sso : null;
      gate = {
        orgId, pageId, slug, access: page.access,
        ssoDomains: sso ? sso.domains.filter((d) => d.verified).map((d) => d.domain) : [],
        sso: sso ? { tenantId: sso.tenantId, providerId: SSO_PROVIDER_ID[sso.protocol], protocol: sso.protocol } : null,
      };
    }
  }
  if (gateCache.size > 5000) gateCache.clear();
  gateCache.set(slug, { at: now, gate });
  return gate;
}

export function clearGateCache(slug?: string) {
  if (slug) gateCache.delete(slug);
  else gateCache.clear();
}

// ---------- Viewer sessions ----------

export const viewerCookieName = (pageId: string) => `sv_v_${pageId}`;
export const VIEWER_MAX_AGE_S = VIEWER_SESSION_DAYS * 86_400;

/** Cookie value: base64url(email).exp.sig, bound to the page. */
export async function signViewer(pageId: string, email: string, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + VIEWER_MAX_AGE_S;
  const body = `${b64u(Buffer.from(email))}.${exp}`;
  const sig = b64u(createHmac("sha256", await serverSecret("viewer")).update(`${pageId}.${body}`).digest());
  return `${body}.${sig}`;
}

/** The viewer's email if the cookie is genuine and unexpired. */
export async function readViewer(pageId: string, value: string | undefined, now = Date.now()): Promise<string | null> {
  if (!value) return null;
  const [e, exp, sig] = value.split(".");
  if (!e || !exp || !sig || !/^\d+$/.test(exp) || Number(exp) * 1000 < now) return null;
  const want = b64u(createHmac("sha256", await serverSecret("viewer")).update(`${pageId}.${e}.${exp}`).digest());
  if (!safeEq(want, sig)) return null;
  return Buffer.from(e, "base64url").toString();
}

const memberCache = new Map<string, { at: number; ok: boolean }>();

/** Is this address a member of the org? (Members always see their own private pages.) */
export async function isMemberEmail(orgId: string, email: string, now = Date.now()): Promise<boolean> {
  const key = `${orgId}:${email}`;
  const hit = memberCache.get(key);
  if (hit && now - hit.at < GATE_TTL_MS) return hit.ok;
  const ok = !(await refs.members(orgId).where("email", "==", email.toLowerCase()).limit(1).get()).empty;
  if (memberCache.size > 5000) memberCache.clear();
  memberCache.set(key, { at: now, ok });
  return ok;
}

/** May this email see the page right now? Rechecked on every request, so removing someone takes effect within 30s. */
export async function viewerAllowed(gate: PageGate, email: string, now = Date.now()): Promise<boolean> {
  return emailAllowed(gate.access, email) || gate.ssoDomains.includes(emailDomain(email)) || (await isMemberEmail(gate.orgId, email, now));
}

/** A signed-in dashboard user (Firebase session cookie) who belongs to the page's org. */
export async function sessionIsMember(gate: PageGate, sessionCookie: string | undefined, now = Date.now()): Promise<boolean> {
  if (!sessionCookie) return false;
  try {
    const decoded = await verifyAuth(sessionCookie, "session", false);
    return !!decoded.email && (await isMemberEmail(gate.orgId, decoded.email, now));
  } catch {
    return false;
  }
}

/** Header the proxy adds once a request passed the gate; pages refuse private content without it. */
export const GATE_HEADER = "x-sv-gate";
export async function gateHeaderValue(pageId: string): Promise<string> {
  return b64u(createHmac("sha256", await serverSecret("gate")).update(pageId).digest());
}
export async function gateHeaderOk(pageId: string, value: string | null): Promise<boolean> {
  return !!value && safeEq(await gateHeaderValue(pageId), value);
}

// ---------- Emailed sign-in links ----------

const linkHash = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * Email a sign-in link if this address may view the page. Says nothing
 * either way, so the form can't be used to probe the list.
 */
export async function requestViewerLink(slug: string, rawEmail: string, now = Date.now()): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  const gate = await privateGate(slug, now);
  if (!gate) return;
  // Page-wide hourly cap so the form can't be used to spam.
  const hour = Math.floor(now / 3_600_000);
  const limiter = refs.page(gate.orgId, gate.pageId).collection("viewerLimiter").doc(String(hour));
  const ok = await firestore().runTransaction(async (tx) => {
    const n = ((await tx.get(limiter)).data()?.n as number | undefined) ?? 0;
    if (n >= VIEWER_LINKS_PER_PAGE_PER_HOUR) return false;
    tx.set(limiter, { n: n + 1, expiresAt: new Date(now + 2 * 3_600_000) });
    return true;
  });
  if (!ok) throw new Error("Too many sign-in requests right now. Try again in an hour.");
  if (!(await viewerAllowed(gate, email, now))) return;

  const token = b64u(randomBytes(32));
  await refs.viewerLink(gate.orgId, gate.pageId, linkHash(token)).set({ email, expiresAt: new Date(now + VIEWER_LINK_TTL_MS), createdAt: now });
  const page = withId<Page>(await refs.page(gate.orgId, gate.pageId).get());
  const host = activeHost(page);
  const url = publicPageUrl(page.slug, `/access/verify?t=${token}`, host);
  const { html, text } = renderEmail({
    brandColor: page.branding.brandColor,
    pageName: page.name,
    heading: `Sign in to ${page.name} status`,
    paragraphs: [`Use this link to view the ${page.name} status page. It works once, for the next 15 minutes.`],
    cta: { label: "View status page", url },
    footer: "If you didn't ask for this, ignore this email.",
  });
  const org = (await refs.org(gate.orgId).get()).data() as Org | undefined;
  const from = hasFeature(entitlementsFor(org, now), "customEmailDomain") ? customFrom(page) ?? undefined : undefined;
  await getMailer().send({ to: email, subject: `Your sign-in link for ${page.name} status`, html, text, from });
}

/** Use a sign-in link once. Returns who it was for, if still valid and still allowed. */
export async function redeemViewerLink(slug: string, token: string, now = Date.now()): Promise<{ pageId: string; email: string } | null> {
  if (!token || token.length > 100) return null;
  const gate = await privateGate(slug, now);
  if (!gate) return null;
  const ref = refs.viewerLink(gate.orgId, gate.pageId, linkHash(token));
  const email = await firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.data() as { email: string; expiresAt: { toMillis(): number } } | undefined;
    if (!d) return null;
    tx.delete(ref);
    return d.expiresAt.toMillis() > now ? d.email : null;
  });
  if (!email || !(await viewerAllowed(gate, email, now))) return null;
  return { pageId: gate.pageId, email };
}

/** "Sign in with SSO" on a private page: an ID token from the org's own tenant, for an allowed address. */
export async function viewerFromSso(slug: string, idToken: string, now = Date.now()): Promise<{ pageId: string; email: string } | null> {
  const gate = await privateGate(slug, now);
  if (!gate?.sso) return null;
  const auth = adminAuth().tenantManager().authForTenant(gate.sso.tenantId);
  const decoded = await auth.verifyIdToken(idToken, true).catch(() => null);
  if (!decoded || decoded.firebase.tenant !== gate.sso.tenantId || now / 1000 - decoded.auth_time > 300) return null;
  const email = (decoded.email ?? "").toLowerCase();
  if (!email || !(await viewerAllowed(gate, email, now))) return null;
  return { pageId: gate.pageId, email };
}

// ---------- Settings ----------

export async function setPageAccess(orgId: string, pageId: string, access: PageAccess) {
  const ref = refs.page(orgId, pageId);
  await ref.update({ access });
  const page = (await ref.get()).data() as Page;
  clearGateCache(page.slug);
  await rebuildSummary(orgId, pageId);
}
