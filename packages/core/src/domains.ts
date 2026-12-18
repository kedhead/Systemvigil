/**
 * Custom domains: a customer serves their status page at e.g. status.acme.com.
 * Pure parts only (validation, DNS record names, states). DNS checks and the
 * hosting provider calls live in db.
 */
import { isIP } from "./net-util";

export const DOMAIN_STATES = ["pending_dns", "provisioning", "active", "error"] as const;
export type DomainState = (typeof DOMAIN_STATES)[number];

export interface DnsRecord {
  type: "TXT" | "CNAME" | "A" | "AAAA" | "MX";
  /** Full record name, e.g. _systemvigil.status.acme.com */
  name: string;
  value: string;
  /** MX only. */
  priority?: number;
  /** Already in place, as far as we can tell. */
  ok?: boolean;
}

/** Stored on the page as `domain`. */
export interface PageDomain {
  hostname: string;
  token: string;
  state: DomainState;
  /** Our own ownership TXT record is in place. */
  verified: boolean;
  /** Added to the hosting provider. */
  linked?: boolean;
  /** Records the customer still needs, from us and the hosting provider. */
  records: DnsRecord[];
  message: string | null;
  checkedAt: number | null;
  activeAt: number | null;
  createdAt: number;
}

/** Hosts customers can never claim. */
const RESERVED_SUFFIXES = ["hosted.app", "web.app", "firebaseapp.com", "run.app", "appspot.com", "googleapis.com", "localhost"];

/** Lowercase, strip scheme/path/port/trailing dot, and check it's a real subdomain-shaped hostname. */
export function normalizeHostname(input: string, ownDomains: string[] = []): string {
  let h = input.trim().toLowerCase();
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//, "").split(/[/?#]/)[0]!.replace(/:\d+$/, "").replace(/\.$/, "");
  if (!h) throw new Error("Enter a domain, e.g. status.yourcompany.com");
  if (isIP(h)) throw new Error("Use a domain name, not an IP address");
  if (h.length > 253) throw new Error("That domain is too long");
  const labels = h.split(".");
  if (labels.length < 2) throw new Error("Use a full domain, e.g. status.yourcompany.com");
  for (const l of labels) {
    if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(l)) throw new Error(`"${l}" isn't a valid part of a domain name`);
  }
  if (!/[a-z]/.test(labels[labels.length - 1]!)) throw new Error("That doesn't end in a real top-level domain");
  for (const r of [...RESERVED_SUFFIXES, ...ownDomains.filter(Boolean)]) {
    const s = r.toLowerCase();
    if (h === s || h.endsWith(`.${s}`)) throw new Error("That domain can't be used");
  }
  return h;
}

/** A bare apex (acme.com) can't take a CNAME at most DNS hosts; we warn about it. */
export function isApex(hostname: string): boolean {
  return hostname.split(".").length === 2;
}

export const verifyRecordName = (hostname: string) => `_systemvigil.${hostname}`;
export const verifyRecordValue = (token: string) => `systemvigil-verify=${token}`;

export function ownershipRecord(d: Pick<PageDomain, "hostname" | "token">, ok?: boolean): DnsRecord {
  return { type: "TXT", name: verifyRecordName(d.hostname), value: verifyRecordValue(d.token), ...(ok === undefined ? {} : { ok }) };
}

/** True if any TXT value (as returned by DNS, possibly split into chunks) matches. */
export function txtMatches(records: string[][], token: string): boolean {
  const want = verifyRecordValue(token);
  return records.some((chunks) => chunks.join("").trim() === want);
}

export const DOMAIN_STATE_LABEL: Record<DomainState, string> = {
  pending_dns: "Waiting for DNS",
  provisioning: "Setting up HTTPS",
  active: "Live",
  error: "Needs attention",
};

/** The page's custom domain if it is live, else null. */
export function activeHost(p: { domain?: Pick<PageDomain, "state" | "hostname"> | null } | null | undefined): string | null {
  return p?.domain?.state === "active" ? p.domain.hostname : null;
}

// ---------- Custom email sending domain ----------

export type EmailDomainState = "pending" | "verified" | "failed";

/** Stored on the page as `emailDomain`: subscriber emails come from local@domain once verified. */
export interface PageEmailDomain {
  domain: string;
  /** The part before @, e.g. "status". */
  localPart: string;
  /** Display name; defaults to the page name. */
  fromName: string | null;
  /** Resend domain id. */
  providerId: string | null;
  state: EmailDomainState;
  records: DnsRecord[];
  message: string | null;
  checkedAt: number | null;
  verifiedAt: number | null;
  createdAt: number;
}

export function normalizeLocalPart(input: string): string {
  const l = input.trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9._+-]{0,62}[a-z0-9])?$/.test(l) || l.includes("..")) throw new Error("Use a simple address like status or no-reply");
  return l;
}

/** `"Acme Status" <status@acme.com>`, quoting the name safely. */
export function fromHeader(name: string, address: string): string {
  const clean = name.replace(/[\r\n"<>\\]/g, "").trim().slice(0, 80) || address;
  return `"${clean}" <${address}>`;
}

/** The From header for subscriber mail, or null to use ours. */
export function customFrom(p: { name: string; emailDomain?: PageEmailDomain | null }): string | null {
  const d = p.emailDomain;
  if (!d || d.state !== "verified") return null;
  return fromHeader(d.fromName || p.name, `${d.localPart}@${d.domain}`);
}
