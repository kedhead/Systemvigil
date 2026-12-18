/**
 * Custom email sending domains through Resend's Domains API. A page claims a
 * domain (`emailDomains/{domain}`), we register it with Resend and show its
 * SPF/DKIM records; once Resend verifies them, subscriber mail for that page
 * is sent from local@domain.
 */
import { Resend } from "resend";
import { type DnsRecord, type PageEmailDomain } from "@systemvigil/core";
import { firestore } from "./admin";
import { refs } from "./refs";

export interface EmailDomainClaim {
  orgId: string;
  pageId: string;
  verified: boolean;
  checkedAt: number | null;
  createdAt: number;
}

function client(): Resend {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("Email sending isn't set up on this server yet (RESEND_API_KEY)");
  return new Resend(key);
}

interface ResendRecord { record?: string; name?: string; type?: string; value?: string; status?: string; priority?: number }

/** Resend gives names relative to the domain ("send", "resend._domainkey"). */
export function toDnsRecords(domain: string, records: ResendRecord[] | undefined): DnsRecord[] {
  return (records ?? [])
    .filter((r) => r.record === "SPF" || r.record === "DKIM")
    .filter((r) => r.type && r.name && r.value && ["MX", "TXT", "CNAME"].includes(r.type))
    .map((r) => ({
      type: r.type as DnsRecord["type"],
      name: r.name === "@" || r.name === domain ? domain : `${r.name}.${domain}`,
      value: r.value!,
      ...(r.type === "MX" ? { priority: r.priority ?? 10 } : {}),
      ok: r.status === "verified",
    }));
}

const stateOf = (status: string | undefined): PageEmailDomain["state"] => (status === "verified" ? "verified" : status === "failed" ? "failed" : "pending");

export class EmailDomainTakenError extends Error {
  constructor(domain: string) {
    super(`${domain} is already used for email by another status page`);
    this.name = "EmailDomainTakenError";
  }
}

export async function setEmailDomain(
  orgId: string,
  pageId: string,
  input: { domain: string; localPart: string; fromName: string | null },
  now = Date.now(),
): Promise<PageEmailDomain> {
  const claimRef = refs.emailDomain(input.domain);
  // Reserve first so two pages can't race for the same domain.
  await firestore().runTransaction(async (tx) => {
    const claim = await tx.get(claimRef);
    if (claim.exists && (claim.data()!.orgId !== orgId || claim.data()!.pageId !== pageId)) throw new EmailDomainTakenError(input.domain);
    tx.set(claimRef, { orgId, pageId, verified: false, checkedAt: null, createdAt: now } satisfies EmailDomainClaim);
  });
  const pageRef = refs.page(orgId, pageId);
  const prev = ((await pageRef.get()).data() as { emailDomain?: PageEmailDomain | null } | undefined)?.emailDomain;
  // Same domain again: keep the Resend registration, just change the address.
  if (prev && prev.domain === input.domain) {
    const next = { ...prev, localPart: input.localPart, fromName: input.fromName };
    await pageRef.update({ emailDomain: next });
    return next;
  }
  let created: { id: string; status?: string; records?: ResendRecord[] };
  try {
    const { data, error } = await client().domains.create({ name: input.domain });
    if (error || !data) throw new Error(error?.message ?? "Resend didn't accept the domain");
    created = data as unknown as typeof created;
  } catch (e) {
    await claimRef.delete().catch(() => {});
    throw e;
  }
  if (prev) await releaseEmailDomain(orgId, pageId, prev);
  const next: PageEmailDomain = {
    domain: input.domain,
    localPart: input.localPart,
    fromName: input.fromName,
    providerId: created.id,
    state: stateOf(created.status),
    records: toDnsRecords(input.domain, created.records),
    message: null,
    checkedAt: now,
    verifiedAt: null,
    createdAt: now,
  };
  await pageRef.update({ emailDomain: next });
  return next;
}

async function releaseEmailDomain(orgId: string, pageId: string, d: PageEmailDomain) {
  const claimRef = refs.emailDomain(d.domain);
  const claim = await claimRef.get();
  if (claim.exists && claim.data()!.pageId === pageId && claim.data()!.orgId === orgId) await claimRef.delete();
  if (d.providerId) await client().domains.remove(d.providerId).catch((e) => console.error("[email-domain] remove", d.domain, e));
}

export async function removeEmailDomain(orgId: string, pageId: string): Promise<string | null> {
  const pageRef = refs.page(orgId, pageId);
  const d = ((await pageRef.get()).data() as { emailDomain?: PageEmailDomain | null } | undefined)?.emailDomain;
  if (!d) return null;
  await pageRef.update({ emailDomain: null });
  await releaseEmailDomain(orgId, pageId, d);
  return d.domain;
}

/** Ask Resend to re-check the records and store what it says. */
export async function checkEmailDomain(orgId: string, pageId: string, now = Date.now()): Promise<PageEmailDomain | null> {
  const pageRef = refs.page(orgId, pageId);
  const d = ((await pageRef.get()).data() as { emailDomain?: PageEmailDomain | null } | undefined)?.emailDomain;
  if (!d?.providerId) return d ?? null;
  const next: PageEmailDomain = { ...d, checkedAt: now };
  try {
    const r = client();
    if (d.state !== "verified") await r.domains.verify(d.providerId);
    const { data, error } = await r.domains.get(d.providerId);
    if (error || !data) throw new Error(error?.message ?? "Resend didn't return the domain");
    const got = data as unknown as { status?: string; records?: ResendRecord[] };
    next.records = toDnsRecords(d.domain, got.records);
    next.state = stateOf(got.status);
    next.message = next.state === "failed" ? "Resend couldn't verify these records. Check them for typos, then check again." : null;
    if (next.state === "verified") next.verifiedAt = d.verifiedAt ?? now;
  } catch (e) {
    next.message = e instanceof Error ? e.message : String(e);
  }
  await firestore().runTransaction(async (tx) => {
    const cur = ((await tx.get(pageRef)).data() as { emailDomain?: PageEmailDomain | null } | undefined)?.emailDomain;
    if (cur?.providerId !== d.providerId) return;
    tx.update(pageRef, { emailDomain: next });
    tx.update(refs.emailDomain(d.domain), { verified: next.state === "verified", checkedAt: now });
  });
  return next;
}

/** Worker: re-check unverified sending domains (Resend also checks on its own for 72h). */
export async function runEmailDomainChecks(now = Date.now()) {
  const pending = await firestore().collection("emailDomains").where("verified", "==", false).get();
  let checked = 0;
  for (const c of pending.docs) {
    const claim = c.data() as EmailDomainClaim;
    // Every 15 minutes is plenty; Resend rate-limits verify calls.
    if (claim.checkedAt && now - claim.checkedAt < 15 * 60_000) continue;
    await checkEmailDomain(claim.orgId, claim.pageId, now).catch((e) => console.error("[email-domain] check", c.id, e));
    checked++;
  }
  return { pending: pending.size, checked };
}
