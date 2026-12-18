/**
 * Custom domains. A page claims a hostname (`domains/{hostname}`, unique), the
 * customer proves ownership with a TXT record, then the hosting provider adds
 * the domain and issues a certificate. The web app's proxy routes requests on
 * an active domain to that page.
 */
import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import {
  entitlementsFor,
  hasFeature,
  ownershipRecord,
  txtMatches,
  type DnsRecord,
  type Org,
  type Page,
  type PageDomain,
} from "@systemvigil/core";
import { adminApp, firestore } from "./admin";
import { refs, withId } from "./refs";

/** `domains/{hostname}` */
export interface DomainClaim {
  orgId: string;
  pageId: string;
  slug: string;
  /** Requests are routed only once the domain is active. */
  active: boolean;
  checkedAt?: number | null;
  createdAt: number;
}

// ---------- Hosting provider ----------

export interface ProviderStatus {
  ready: boolean;
  records: DnsRecord[];
  message: string | null;
}

export interface DomainProvider {
  add(hostname: string): Promise<void>;
  status(hostname: string): Promise<ProviderStatus>;
  remove(hostname: string): Promise<void>;
}

/**
 * Firebase App Hosting: link the domain to our backend through its API. Set
 * APPHOSTING_BACKEND=projects/<p>/locations/<region>/backends/<id>.
 */
export function appHostingProvider(backend: string): DomainProvider {
  const root = (process.env.APPHOSTING_API_ROOT ?? "https://firebaseapphosting.googleapis.com").replace(/\/+$/, "");
  async function call(method: string, path: string, body?: unknown) {
    // APPHOSTING_TOKEN is a test hook; in production the service account's credential is used.
    const cred = adminApp().options.credential;
    const token = process.env.APPHOSTING_TOKEN ?? (cred ? (await cred.getAccessToken()).access_token : "");
    const res = await fetch(`${root}/v1/${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, json };
  }
  const fail = (what: string, r: { status: number; json: Record<string, unknown> }) =>
    new Error(`${what} failed (HTTP ${r.status}): ${(r.json.error as { message?: string } | undefined)?.message ?? "unknown error"}`);
  return {
    async add(hostname) {
      const r = await call("POST", `${backend}/domains?domainId=${encodeURIComponent(hostname)}`, {});
      if (r.status === 409) return; // already linked
      if (r.status >= 300) throw fail("Adding the domain to App Hosting", r);
    },
    async status(hostname) {
      const r = await call("GET", `${backend}/domains/${encodeURIComponent(hostname)}`);
      if (r.status === 404) return { ready: false, records: [], message: "Not linked to hosting yet" };
      if (r.status >= 300) throw fail("Checking the domain", r);
      return parseAppHostingStatus(r.json);
    },
    async remove(hostname) {
      const r = await call("DELETE", `${backend}/domains/${encodeURIComponent(hostname)}`);
      if (r.status >= 300 && r.status !== 404) throw fail("Removing the domain", r);
    },
  };
}

interface AhRecord { domainName?: string; type?: string; rdata?: string; requiredAction?: string }
interface AhStatus {
  hostState?: string; ownershipState?: string; certState?: string;
  requiredDnsUpdates?: Array<{ desired?: Array<{ records?: AhRecord[] }>; discovered?: Array<{ records?: AhRecord[] }> }>;
  issues?: Array<{ message?: string }>;
}

/** Turn App Hosting's Domain resource into the records the customer must add or remove. */
export function parseAppHostingStatus(domain: Record<string, unknown>): ProviderStatus {
  const s = (domain.customDomainStatus ?? {}) as AhStatus;
  const ready = s.hostState === "HOST_ACTIVE" && s.certState === "CERT_ACTIVE" && s.ownershipState === "OWNERSHIP_ACTIVE";
  const add: DnsRecord[] = [];
  const remove: string[] = [];
  for (const u of s.requiredDnsUpdates ?? []) {
    for (const set of u.desired ?? []) {
      for (const r of set.records ?? []) {
        if (r.requiredAction !== "ADD" || !r.type || !r.domainName || !r.rdata) continue;
        if (!["A", "AAAA", "CNAME", "TXT"].includes(r.type)) continue;
        add.push({ type: r.type as DnsRecord["type"], name: r.domainName.replace(/\.$/, ""), value: r.rdata, ok: false });
      }
    }
    for (const set of u.discovered ?? []) {
      for (const r of set.records ?? []) if (r.requiredAction === "REMOVE" && r.type && r.rdata) remove.push(`${r.type} ${r.rdata}`);
    }
  }
  const issue = s.issues?.map((i) => i.message).filter(Boolean).join(" ") || null;
  const message = remove.length ? `Remove these old records: ${remove.join(", ")}.${issue ? ` ${issue}` : ""}` : issue;
  return { ready, records: add, message: ready ? null : message };
}

/** No provider (local dev): a verified domain counts as active straight away. */
const devProvider: DomainProvider = {
  async add() {},
  async status() { return { ready: true, records: [], message: null }; },
  async remove() {},
};

export function domainProvider(): DomainProvider {
  const backend = process.env.APPHOSTING_BACKEND;
  return backend ? appHostingProvider(backend) : devProvider;
}

// ---------- Claim, verify, release ----------

export class DomainTakenError extends Error {
  constructor(hostname: string) {
    super(`${hostname} is already connected to another status page`);
    this.name = "DomainTakenError";
  }
}

/** Claim a hostname for a page (replacing any domain it had). */
export async function setCustomDomain(orgId: string, pageId: string, hostname: string, now = Date.now()): Promise<PageDomain> {
  const domain: PageDomain = {
    hostname,
    token: randomBytes(12).toString("hex"),
    state: "pending_dns",
    verified: false,
    records: [],
    message: null,
    checkedAt: null,
    activeAt: null,
    createdAt: now,
  };
  domain.records = [ownershipRecord(domain, false)];
  let previous: string | null = null;
  await firestore().runTransaction(async (tx) => {
    const pageRef = refs.page(orgId, pageId);
    const page = withId<Page & { domain?: PageDomain | null }>(await tx.get(pageRef));
    const claim = await tx.get(refs.domain(hostname));
    if (claim.exists && (claim.data()!.orgId !== orgId || claim.data()!.pageId !== pageId)) throw new DomainTakenError(hostname);
    previous = page.domain?.hostname && page.domain.hostname !== hostname ? page.domain.hostname : null;
    if (previous) tx.delete(refs.domain(previous));
    tx.set(refs.domain(hostname), { orgId, pageId, slug: page.slug, active: false, createdAt: now } satisfies DomainClaim);
    tx.update(pageRef, { domain, customDomain: hostname });
  });
  if (previous) await domainProvider().remove(previous).catch((e) => console.error("[domains] remove", previous, e));
  return domain;
}

export async function removeCustomDomain(orgId: string, pageId: string): Promise<string | null> {
  let hostname: string | null = null;
  await firestore().runTransaction(async (tx) => {
    const pageRef = refs.page(orgId, pageId);
    const page = (await tx.get(pageRef)).data() as { domain?: PageDomain | null } | undefined;
    hostname = page?.domain?.hostname ?? null;
    if (!hostname) return;
    const claim = await tx.get(refs.domain(hostname));
    if (claim.exists && claim.data()!.pageId === pageId) tx.delete(claim.ref);
    tx.update(pageRef, { domain: null, customDomain: null });
  });
  if (hostname) await domainProvider().remove(hostname).catch((e) => console.error("[domains] remove", hostname, e));
  return hostname;
}

async function ownershipOk(d: PageDomain): Promise<boolean> {
  try {
    return txtMatches(await resolveTxt(ownershipRecord(d).name), d.token);
  } catch {
    return false; // NXDOMAIN / no records yet
  }
}

/**
 * Re-check one page's domain: our TXT record first, then link it to hosting
 * and follow the certificate. Safe to call as often as you like.
 */
export async function checkCustomDomain(orgId: string, pageId: string, now = Date.now()): Promise<PageDomain | null> {
  const pageRef = refs.page(orgId, pageId);
  const d = ((await pageRef.get()).data() as { domain?: PageDomain | null } | undefined)?.domain;
  if (!d) return null;
  const next: PageDomain = { ...d, checkedAt: now };
  const verified = d.verified || (await ownershipOk(d));
  next.verified = verified;
  if (!verified) {
    next.state = "pending_dns";
    next.records = [ownershipRecord(d, false)];
    next.message = "We can't see the TXT record yet. DNS changes can take a few minutes, sometimes up to an hour.";
  } else {
    const provider = domainProvider();
    try {
      if (!d.linked) {
        await provider.add(d.hostname);
        next.linked = true;
      }
      const st = await provider.status(d.hostname);
      next.records = [ownershipRecord(d, true), ...st.records];
      next.message = st.message;
      if (st.ready) {
        next.state = "active";
        next.activeAt = d.activeAt ?? now;
      } else {
        next.state = st.records.length ? "pending_dns" : "provisioning";
        // Once live, a hiccup at the provider doesn't take the page down.
        if (d.state === "active") next.state = "active";
      }
    } catch (e) {
      next.state = d.state === "active" ? "active" : "error";
      next.message = e instanceof Error ? e.message : String(e);
    }
  }
  // Only write if the page still has this domain.
  await firestore().runTransaction(async (tx) => {
    const cur = ((await tx.get(pageRef)).data() as { domain?: PageDomain | null } | undefined)?.domain;
    if (cur?.hostname !== d.hostname || cur.token !== d.token) return;
    tx.update(pageRef, { domain: next });
    tx.update(refs.domain(d.hostname), { active: next.state === "active", checkedAt: now });
  });
  return next;
}

/** Worker: re-check domains that aren't live yet (and live ones hourly). */
export async function runDomainChecks(now = Date.now()) {
  const claims = await firestore().collection("domains").get();
  let checked = 0;
  for (const c of claims.docs) {
    const claim = c.data() as DomainClaim;
    // Not live yet: every pass (5 min). Live: hourly, to catch certificate problems.
    if (claim.active && now - (claim.checkedAt ?? 0) < 3_600_000) continue;
    await checkCustomDomain(claim.orgId, claim.pageId, now).catch((e) => console.error("[domains] check", c.id, e));
    checked++;
  }
  return { domains: claims.size, checked };
}

// ---------- Routing ----------

export interface DomainRoute {
  slug: string;
  /** false when the org's plan no longer includes custom domains: visitors are sent to the app address. */
  live: boolean;
}

const cache = new Map<string, { route: DomainRoute | null; at: number }>();
const TTL_MS = 60_000;

/** Where an active custom domain points, or null. Cached for a minute per instance. */
export async function domainRoute(hostname: string, now = Date.now()): Promise<DomainRoute | null> {
  const hit = cache.get(hostname);
  if (hit && now - hit.at < TTL_MS) return hit.route;
  const snap = await refs.domain(hostname).get();
  const claim = snap.data() as DomainClaim | undefined;
  let route: DomainRoute | null = null;
  if (claim?.active) {
    const org = (await refs.org(claim.orgId).get()).data() as Org | undefined;
    route = { slug: claim.slug, live: hasFeature(entitlementsFor(org, now), "customDomain") };
  }
  if (cache.size > 5000) cache.clear();
  cache.set(hostname, { route, at: now });
  return route;
}

/** Slug for an active custom domain, or null. */
export async function slugForDomain(hostname: string, now = Date.now()): Promise<string | null> {
  return (await domainRoute(hostname, now))?.slug ?? null;
}
