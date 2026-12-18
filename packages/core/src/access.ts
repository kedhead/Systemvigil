/**
 * Private status pages: who may view a page. Pure logic; signing lives in db.
 */

export interface PageAccess {
  /** Only allowed viewers can see the page. */
  private: boolean;
  /** Exact addresses, lowercased. */
  emails: string[];
  /** Whole email domains ("acme.com"), lowercased. Subdomains don't match. */
  domains: string[];
}

export const PUBLIC_ACCESS: PageAccess = { private: false, emails: [], domains: [] };
export const MAX_ACCESS_ENTRIES = 500;
export const VIEWER_SESSION_DAYS = 30;
export const VIEWER_LINK_TTL_MS = 15 * 60_000;
export const VIEWER_LINKS_PER_PAGE_PER_HOUR = 60;

/** Paths of a private page that work without viewer access (sign-in and email-token links). */
export const OPEN_PRIVATE_PATHS = ["/access", "/access/verify", "/confirm", "/unsubscribe", "/unsubscribe/one-click"];

const EMAIL = /^[^\s@]+@([a-z0-9-]+\.)+[a-z]{2,}$/;
const DOMAIN = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/**
 * One entry per line (or comma): "ann@acme.com" is an address, "acme.com" or
 * "@acme.com" a whole domain. Throws on anything else.
 */
export function parseAccessList(text: string): Pick<PageAccess, "emails" | "domains"> {
  const emails = new Set<string>();
  const domains = new Set<string>();
  for (const raw of text.split(/[\n,;]+/)) {
    const v = raw.trim().toLowerCase();
    if (!v) continue;
    if (v.startsWith("@") && DOMAIN.test(v.slice(1))) domains.add(v.slice(1));
    else if (EMAIL.test(v)) emails.add(v);
    else if (DOMAIN.test(v)) domains.add(v);
    else throw new Error(`"${raw.trim()}" isn't an email address or a domain`);
  }
  if (emails.size + domains.size > MAX_ACCESS_ENTRIES) throw new Error(`Up to ${MAX_ACCESS_ENTRIES} addresses and domains`);
  return { emails: [...emails].sort(), domains: [...domains].sort() };
}

export function formatAccessList(a: Pick<PageAccess, "emails" | "domains">): string {
  return [...a.domains, ...a.emails].join("\n");
}

/** Is this address on the page's list (members are checked separately)? */
export function emailAllowed(access: Pick<PageAccess, "emails" | "domains">, email: string): boolean {
  const e = email.trim().toLowerCase();
  if (!EMAIL.test(e)) return false;
  if (access.emails.includes(e)) return true;
  return access.domains.includes(e.slice(e.lastIndexOf("@") + 1));
}

/** "/s/acme/incidents/x" -> "/incidents/x"; also used for custom-domain paths. */
export function isOpenPrivatePath(rest: string): boolean {
  const p = rest.replace(/\/+$/, "") || "/";
  return OPEN_PRIVATE_PATHS.includes(p);
}
