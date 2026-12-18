/**
 * Single sign-on: each org gets its own Identity Platform tenant with one
 * SAML or OIDC provider. Pure logic and validation; the db layer talks to
 * Identity Platform.
 */
import { normalizeHostname } from "./domains";

export const SSO_PROTOCOLS = ["saml", "oidc"] as const;
export type SsoProtocol = (typeof SSO_PROTOCOLS)[number];

/** Provider ids inside the org's tenant. */
export const SSO_PROVIDER_ID: Record<SsoProtocol, string> = { saml: "saml.sso", oidc: "oidc.sso" };

export interface SsoDomain {
  domain: string;
  token: string;
  verified: boolean;
  verifiedAt?: number | null;
}

export interface SsoSaml {
  idpEntityId: string;
  ssoUrl: string;
  /** PEM certificate(s) the IdP signs with. */
  certificates: string[];
}

export interface SsoOidc {
  issuer: string;
  clientId: string;
  /** Stored by Identity Platform only; never kept in Firestore. */
  hasSecret: boolean;
}

export interface OrgSso {
  /** Identity Platform tenant for this org. */
  tenantId: string;
  protocol: SsoProtocol;
  saml?: SsoSaml | null;
  oidc?: SsoOidc | null;
  /** Provider set up and switched on. */
  enabled: boolean;
  /** Members (except owners) must sign in with SSO. */
  enforce: boolean;
  /** Email domains whose people sign in with this org's SSO. Verified by DNS. */
  domains: SsoDomain[];
  updatedAt: number;
}

export const ssoRecordName = (domain: string) => `_systemvigil-sso.${domain}`;
export const ssoRecordValue = (token: string) => `systemvigil-sso=${token}`;

export function ssoTxtMatches(records: string[][], token: string): boolean {
  const want = ssoRecordValue(token);
  return records.some((chunks) => chunks.join("").trim() === want);
}

/** Domains people sign in from: "acme.com" (no subdomain rules, no public mail providers). */
const PUBLIC_MAIL = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "yandex.com", "mail.com"]);

export function normalizeSsoDomain(input: string): string {
  const raw = input.trim().toLowerCase().replace(/^@/, "");
  const d = normalizeHostname(raw.includes("@") ? raw.slice(raw.lastIndexOf("@") + 1) : raw);
  if (PUBLIC_MAIL.has(d)) throw new Error(`${d} is a public email provider, so it can't be tied to one company's SSO`);
  return d;
}

export function emailDomain(email: string): string {
  const e = email.trim().toLowerCase();
  return e.slice(e.lastIndexOf("@") + 1);
}

/** Is this address on one of the org's verified SSO domains? */
export function ssoCoversEmail(sso: Pick<OrgSso, "domains"> | null | undefined, email: string): boolean {
  const d = emailDomain(email);
  return !!sso?.domains.some((x) => x.verified && x.domain === d);
}

function httpsUrl(v: string, what: string): string {
  let u: URL;
  try {
    u = new URL(v.trim());
  } catch {
    throw new Error(`${what} must be a full https:// URL`);
  }
  if (u.protocol !== "https:") throw new Error(`${what} must start with https://`);
  return v.trim();
}

/** Split pasted PEM text into certificates; accepts bare base64 too. */
export function parseCertificates(text: string): string[] {
  const pem = [...text.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)].map((m) => m[1]!.replace(/\s+/g, ""));
  const bodies = pem.length ? pem : text.trim() ? [text.replace(/\s+/g, "")] : [];
  if (!bodies.length) throw new Error("Paste the IdP's signing certificate");
  for (const b of bodies) {
    if (!/^[A-Za-z0-9+/]+=*$/.test(b) || b.length < 200) throw new Error("That doesn't look like an X.509 certificate (PEM)");
  }
  return bodies.map((b) => `-----BEGIN CERTIFICATE-----\n${b.match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----`);
}

export function parseSaml(input: { idpEntityId: string; ssoUrl: string; certificate: string }): SsoSaml {
  const idpEntityId = input.idpEntityId.trim();
  if (!idpEntityId || idpEntityId.length > 1024) throw new Error("Enter the IdP entity ID (issuer)");
  return { idpEntityId, ssoUrl: httpsUrl(input.ssoUrl, "The SSO URL"), certificates: parseCertificates(input.certificate) };
}

export function parseOidc(input: { issuer: string; clientId: string }): Omit<SsoOidc, "hasSecret"> {
  const clientId = input.clientId.trim();
  if (!clientId || clientId.length > 512) throw new Error("Enter the client ID");
  return { issuer: httpsUrl(input.issuer, "The issuer").replace(/\/$/, ""), clientId };
}

/** What the customer's IdP needs from us (SAML service provider details). */
export function samlServiceProvider(authDomain: string, tenantId: string) {
  return {
    entityId: `systemvigil-${tenantId}`,
    acsUrl: `https://${authDomain}/__/auth/handler`,
  };
}

/** Members who must use SSO when it's enforced (owners keep password sign-in as a way back in). */
export function ssoRequiredFor(sso: Pick<OrgSso, "enabled" | "enforce" | "domains"> | null | undefined, role: string, email: string): boolean {
  return !!sso?.enabled && sso.enforce && role !== "owner" && ssoCoversEmail(sso, email);
}
