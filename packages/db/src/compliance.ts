/**
 * Subscriber compliance: a consent log per org, CSV exports, erasure
 * requests and clean-up of sign-ups that were never confirmed.
 */
import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import {
  CONSENT_METHOD_LABELS,
  UNCONFIRMED_TTL_DAYS,
  formatPhone,
  toCsv,
  type Consent,
  type Subscriber,
} from "@systemvigil/core";
import { firestore } from "./admin";
import { refs, withId } from "./refs";

export type ConsentAction = "requested" | "confirmed" | "imported" | "unsubscribed" | "opted_out_sms" | "removed_by_team" | "erased" | "expired";

export interface ConsentLogEntry {
  at: number;
  action: ConsentAction;
  channel: "email" | "sms";
  pageId: string | null;
  /** SHA-256 of the address or number, so the log survives an erasure without keeping it. */
  targetHash: string;
  method?: string | null;
  by?: string | null;
}

export const hashTarget = (target: string) => createHash("sha256").update(target.trim().toLowerCase()).digest("hex");

/** Kept 3 years (TTL on expiresAt). */
export async function logConsent(orgId: string, e: Omit<ConsentLogEntry, "targetHash"> & { target: string }) {
  const { target, ...rest } = e;
  await refs.consentLog(orgId).add({ ...rest, targetHash: hashTarget(target), expiresAt: Timestamp.fromMillis(e.at + 3 * 365 * 86_400_000) })
    .catch((err) => console.error("[compliance] log", err));
}

export function consentRecord(input: { method: Consent["method"]; wording: string; ip?: string | null; userAgent?: string | null; by?: string | null }, now: number): Consent {
  return {
    method: input.method, wording: input.wording, requestedAt: now,
    requestIp: input.ip ?? null, userAgent: input.userAgent ? input.userAgent.slice(0, 200) : null, by: input.by ?? null,
    confirmedAt: null, confirmIp: null,
  };
}

/** Every subscriber of every page in the org, with consent evidence, as CSV. */
export async function exportSubscribersCsv(orgId: string): Promise<{ csv: string; count: number }> {
  const pages = await refs.org(orgId).collection("pages").get();
  const rows: unknown[][] = [];
  for (const p of pages.docs) {
    const subs = await refs.subscribers(orgId, p.id).get();
    for (const d of subs.docs) {
      const s = withId<Subscriber>(d);
      const c = s.consent;
      rows.push([
        p.data().name, s.channel, s.channel === "sms" ? formatPhone(s.target) : s.target, s.confirmed ? "confirmed" : "pending",
        s.componentIds.length || s.groupIds?.length ? [...(s.groupIds ?? []).map((g) => `group:${g}`), ...s.componentIds].join(" ") : "all",
        new Date(s.createdAt).toISOString(), s.confirmedAt ? new Date(s.confirmedAt).toISOString() : "",
        c ? CONSENT_METHOD_LABELS[c.method] : "Not recorded (before consent tracking)", c?.wording ?? "",
        c?.requestIp ?? "", c?.confirmedAt ? new Date(c.confirmedAt).toISOString() : "", c?.confirmIp ?? "", c?.userAgent ?? "", c?.by ?? "",
      ]);
    }
  }
  const header = ["page", "channel", "address", "status", "components", "subscribed_at", "confirmed_at", "consent_method", "consent_wording", "request_ip", "consent_confirmed_at", "confirm_ip", "user_agent", "imported_by"];
  return { csv: toCsv(header, rows), count: rows.length };
}

/**
 * Right to erasure: remove an address or number from every page in the org,
 * and from the org's notification history. The consent log keeps only a hash.
 */
export async function eraseSubscriber(orgId: string, channel: "email" | "sms", target: string, by: string, now = Date.now()) {
  const pages = await refs.org(orgId).collection("pages").select().get();
  let subscriptions = 0;
  for (const p of pages.docs) {
    const subs = await refs.subscribers(orgId, p.id).where("target", "==", target).get();
    for (const d of subs.docs) {
      if ((d.data() as Subscriber).channel !== channel) continue;
      await d.ref.delete();
      subscriptions++;
    }
  }
  // Delivery history (texts are already stored masked).
  let history = 0;
  if (channel === "email") {
    const log = await refs.notifications().where("orgId", "==", orgId).where("to", "==", target).get();
    for (let i = 0; i < log.docs.length; i += 400) {
      const b = firestore().batch();
      for (const d of log.docs.slice(i, i + 400)) b.delete(d.ref);
      await b.commit();
    }
    history = log.size;
  }
  await logConsent(orgId, { at: now, action: "erased", channel, pageId: null, target, by });
  return { subscriptions, history };
}

/** Worker: delete sign-ups that were never confirmed within UNCONFIRMED_TTL_DAYS. */
export async function purgeUnconfirmed(now = Date.now()) {
  const cutoff = now - UNCONFIRMED_TTL_DAYS * 86_400_000;
  const snap = await firestore().collectionGroup("subscribers").where("confirmed", "==", false).where("createdAt", "<", cutoff).limit(500).get();
  for (const d of snap.docs) {
    await d.ref.delete();
    const orgId = d.ref.parent.parent!.parent.parent!.id;
    const s = d.data() as Subscriber;
    await logConsent(orgId, { at: now, action: "expired", channel: s.channel, pageId: d.ref.parent.parent!.id, target: s.target });
  }
  return { purged: snap.size };
}

/** Recent consent events, newest first (Business). */
export async function listConsentLog(orgId: string, limit = 100) {
  const snap = await refs.consentLog(orgId).orderBy("at", "desc").limit(limit).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as ConsentLogEntry) }));
}
