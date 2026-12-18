/**
 * SMS: sending through Twilio (or the console in dev), phone subscriptions
 * confirmed by a 6-digit code, opt-outs, monthly usage and overage billing.
 */
import { createHash, createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import {
  SMS_CODE_MAX_ATTEMPTS,
  SMS_CODE_TTL_MS,
  SMS_CODES_PER_PAGE_PER_HOUR,
  SMS_MONTHLY_OVERAGE_CAP,
  SMS_OVERAGE_CENTS,
  SMS_CONSENT_WORDING,
  codeText,
  entitlementsFor,
  hasFeature,
  isStopWord,
  maskPhone,
  smsOverage,
  usageMonth,
  type Org,
  type Page,
  type Subscriber,
} from "@systemvigil/core";
import { firestore } from "./admin";
import { enforceSubscriberRoom } from "./orgs";
import { consentRecord, logConsent } from "./compliance";
import { refs, withId } from "./refs";

// ---------- Sending ----------

export interface SmsResult {
  ok: boolean;
  id?: string;
  error?: string;
  /** Provider error code, e.g. Twilio 21610 = recipient replied STOP. */
  code?: number;
}

export interface SmsSender {
  send(to: string, body: string): Promise<SmsResult>;
}

export class ConsoleSms implements SmsSender {
  static outbox: Array<{ to: string; body: string }> = [];
  async send(to: string, body: string): Promise<SmsResult> {
    ConsoleSms.outbox.push({ to, body });
    console.log(`[sms] to=${maskPhone(to)} ${body}`);
    return { ok: true, id: `console-${ConsoleSms.outbox.length}` };
  }
}

/** Twilio Messages API. Prefer a Messaging Service (handles opt-outs and number pools). */
export class TwilioSms implements SmsSender {
  constructor(
    private sid: string,
    private token: string,
    private from: { messagingServiceSid?: string; number?: string },
    private base = (process.env.TWILIO_API_BASE ?? "https://api.twilio.com").replace(/\/+$/, ""),
  ) {}
  async send(to: string, body: string): Promise<SmsResult> {
    const form = new URLSearchParams({ To: to, Body: body });
    if (this.from.messagingServiceSid) form.set("MessagingServiceSid", this.from.messagingServiceSid);
    else if (this.from.number) form.set("From", this.from.number);
    try {
      const res = await fetch(`${this.base}/2010-04-01/Accounts/${this.sid}/Messages.json`, {
        method: "POST",
        headers: { authorization: `Basic ${Buffer.from(`${this.sid}:${this.token}`).toString("base64")}`, "content-type": "application/x-www-form-urlencoded" },
        body: form,
        signal: AbortSignal.timeout(10_000),
      });
      const json = (await res.json().catch(() => ({}))) as { sid?: string; code?: number; message?: string };
      if (res.ok) return { ok: true, id: json.sid };
      return { ok: false, code: json.code, error: `Twilio ${res.status}${json.code ? ` (${json.code})` : ""}: ${json.message ?? "error"}` };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

let sender: SmsSender | undefined;
export function getSms(): SmsSender {
  if (sender) return sender;
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  sender = sid && token
    ? new TwilioSms(sid, token, { messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID, number: process.env.TWILIO_FROM_NUMBER })
    : new ConsoleSms();
  return sender;
}
export function setSms(s: SmsSender) {
  sender = s;
}
export const smsConfigured = () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN) || process.env.SMS_CONSOLE === "1";

/** Twilio error codes that mean "this number can't get texts": opted out, invalid, landline. */
const DEAD_NUMBER_CODES = new Set([21610, 21211, 21614, 21612]);

// ---------- Usage ----------

export interface SmsUsage {
  month: string;
  smsSent: number;
  /** Overage already invoiced for this month. */
  billedAt?: number | null;
}

export async function smsSentThisMonth(orgId: string, now = Date.now()): Promise<number> {
  return ((await refs.usage(orgId, usageMonth(now)).get()).data()?.smsSent as number | undefined) ?? 0;
}

async function countSms(orgId: string, n: number, now: number) {
  if (n <= 0) return;
  const month = usageMonth(now);
  await refs.usage(orgId, month).set({ month, smsSent: FieldValue.increment(n) }, { merge: true });
}

/**
 * Texts the org may still send this month. Paying customers get the included
 * texts plus the overage cap. Trials and internal orgs have nobody to bill,
 * so they stop at the included texts.
 */
export async function smsBudgetLeft(orgId: string, included: number, now = Date.now(), org?: Org): Promise<number> {
  const [already, o] = await Promise.all([smsSentThisMonth(orgId, now), org ?? refs.org(orgId).get().then((d) => d.data() as Org | undefined)]);
  const billable = !!o?.stripeSubscriptionId && !!process.env.STRIPE_SECRET_KEY;
  return Math.max(0, included + (billable ? SMS_MONTHLY_OVERAGE_CAP : 0) - already);
}

// ---------- Opt-outs ----------

/** STOP from a number: remove it from every page and remember it, so a stale form can't re-add it silently. */
export async function optOutPhone(phone: string, now = Date.now()): Promise<number> {
  await refs.smsOptOut(phone).set({ at: now });
  const subs = await firestore().collectionGroup("subscribers").where("target", "==", phone).get();
  await Promise.all(subs.docs.filter((d) => d.data().channel === "sms").map(async (d) => {
    await d.ref.delete();
    await logConsent(d.ref.parent.parent!.parent.parent!.id, { at: now, action: "opted_out_sms", channel: "sms", pageId: d.ref.parent.parent!.id, target: phone });
  }));
  return subs.size;
}

// ---------- Subscribing ----------

const hashCode = (subId: string, code: string) => createHash("sha256").update(`${subId}:${code}`).digest("hex");

export class SmsUnavailableError extends Error {
  constructor(msg = "Text alerts aren't available on this page") {
    super(msg);
    this.name = "SmsUnavailableError";
  }
}

/** Step 1: store the choice and text a code. Returns the pending subscription id. */
export async function requestSmsSubscription(
  orgId: string,
  pageId: string,
  phone: string,
  componentIds: string[],
  groupIds: string[] = [],
  now = Date.now(),
  ctx: { ip?: string | null; userAgent?: string | null } = {},
): Promise<string> {
  const org = (await refs.org(orgId).get()).data() as Org | undefined;
  const ent = entitlementsFor(org, now);
  if (!hasFeature(ent, "sms") || !smsConfigured()) throw new SmsUnavailableError();
  if ((await smsBudgetLeft(orgId, ent.smsIncluded, now, org)) <= 0) throw new SmsUnavailableError("Text sign-ups are paused for this page until next month. Try email instead.");
  // Page-wide hourly cap on codes, so the form can't be used to pump texts.
  const hour = Math.floor(now / 3_600_000);
  const limiter = refs.page(orgId, pageId).collection("smsLimiter").doc(String(hour));
  const sent = await firestore().runTransaction(async (tx) => {
    const n = ((await tx.get(limiter)).data()?.n as number | undefined) ?? 0;
    if (n >= SMS_CODES_PER_PAGE_PER_HOUR) return false;
    tx.set(limiter, { n: n + 1, expiresAt: new Date(now + 2 * 3_600_000) });
    return true;
  });
  if (!sent) throw new Error("Too many sign-ups right now. Try again in an hour.");

  const col = refs.subscribers(orgId, pageId);
  const existing = (await col.where("target", "==", phone).limit(1).get()).docs[0];
  if (!existing || !existing.data().confirmed) await enforceSubscriberRoom(orgId, now);
  const prev = existing?.data() as { codeSentAt?: number } | undefined;
  if (prev?.codeSentAt && now - prev.codeSentAt < 30_000) throw new Error("We just sent a code. Wait a moment before asking for another.");
  const ref = existing?.ref ?? col.doc();
  const pageName = ((await refs.page(orgId, pageId).get()).data() as Page | undefined)?.name ?? "this service";
  const consent = consentRecord({ method: "sms_form", wording: SMS_CONSENT_WORDING(pageName), ip: ctx.ip, userAgent: ctx.userAgent }, now);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const fields = {
    pendingComponentIds: componentIds, pendingGroupIds: groupIds,
    codeHash: hashCode(ref.id, code), codeExpiresAt: now + SMS_CODE_TTL_MS, codeAttempts: 0, codeSentAt: now,
    ...(existing?.data().confirmed ? {} : { consent }),
  };
  if (existing) await ref.update(fields);
  else await ref.set({ channel: "sms", target: phone, componentIds: [], groupIds: [], confirmed: false, token: "", createdAt: now, confirmedAt: null, ...fields });

  const page = withId<Page>(await refs.page(orgId, pageId).get());
  const r = await getSms().send(phone, codeText(page.name, code));
  if (!r.ok) {
    if (r.code && DEAD_NUMBER_CODES.has(r.code)) throw new Error("We can't text that number. Check it's a mobile number that hasn't opted out (text START to re-enable).");
    throw new Error("We couldn't send the code. Try again in a minute.");
  }
  await countSms(orgId, 1, now);
  return ref.id;
}

/** Step 2: check the code. */
export async function confirmSmsSubscription(orgId: string, pageId: string, id: string, code: string, now = Date.now(), ip: string | null = null): Promise<boolean> {
  const ref = refs.subscribers(orgId, pageId).doc(id);
  const ok = await firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const sub = snap.data() as (Subscriber & { codeHash?: string; codeExpiresAt?: number; codeAttempts?: number; pendingComponentIds?: string[] | null; pendingGroupIds?: string[] | null }) | undefined;
    if (!sub || sub.channel !== "sms" || !sub.codeHash || !sub.codeExpiresAt) return false;
    if (now > sub.codeExpiresAt || (sub.codeAttempts ?? 0) >= SMS_CODE_MAX_ATTEMPTS) return false;
    const want = Buffer.from(sub.codeHash, "hex");
    const got = Buffer.from(hashCode(id, code.trim()), "hex");
    if (!timingSafeEqual(want, got)) {
      tx.update(ref, { codeAttempts: (sub.codeAttempts ?? 0) + 1 });
      return false;
    }
    tx.update(ref, {
      confirmed: true, confirmedAt: now,
      componentIds: sub.pendingComponentIds ?? sub.componentIds, groupIds: sub.pendingGroupIds ?? sub.groupIds ?? [],
      pendingComponentIds: null, pendingGroupIds: null, codeHash: null, codeExpiresAt: null, codeAttempts: 0,
      ...(sub.confirmed ? {} : { "consent.confirmedAt": now, "consent.confirmIp": ip }),
    });
    tx.delete(refs.smsOptOut(sub.target));
    return sub.confirmed ? "rescoped" : sub.target;
  });
  if (typeof ok === "string" && ok !== "rescoped") await logConsent(orgId, { at: now, action: "confirmed", channel: "sms", pageId, target: ok, method: "sms_form" });
  return !!ok;
}

// ---------- Notifying ----------

/** Text one message to many subscribers of a page. Counts usage; respects the monthly cap. */
export async function sendSmsToSubscribers(
  orgId: string,
  pageId: string,
  recipients: Array<{ phone: string; subscriberId: string }>,
  body: string,
  included: number,
  now = Date.now(),
): Promise<{ sent: number; failed: number; skipped: number; results: Array<{ subscriberId: string; phone: string; ok: boolean; error?: string }> }> {
  if (!recipients.length) return { sent: 0, failed: 0, skipped: 0, results: [] };
  const budget = await smsBudgetLeft(orgId, included, now);
  const take = recipients.slice(0, budget);
  const results: Array<{ subscriberId: string; phone: string; ok: boolean; error?: string }> = [];
  let i = 0;
  const sms = getSms();
  await Promise.all(Array.from({ length: Math.min(5, take.length) }, async () => {
    while (i < take.length) {
      const r = take[i++]!;
      const res = await sms.send(r.phone, body);
      if (!res.ok && res.code && DEAD_NUMBER_CODES.has(res.code)) await refs.subscribers(orgId, pageId).doc(r.subscriberId).delete().catch(() => {});
      results.push({ subscriberId: r.subscriberId, phone: r.phone, ok: res.ok, error: res.error });
    }
  }));
  const sent = results.filter((r) => r.ok).length;
  await countSms(orgId, sent, now);
  if (recipients.length > take.length) console.warn(`[sms] org ${orgId} hit the monthly cap; skipped ${recipients.length - take.length}`);
  return { sent, failed: results.length - sent, skipped: recipients.length - take.length, results };
}

// ---------- Inbound (STOP) ----------

/** Twilio request signature: base64 HMAC-SHA1 of the URL + sorted form params, keyed by the auth token. */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", authToken).update(data).digest("base64");
}

export function verifyTwilioSignature(authToken: string, url: string, params: Record<string, string>, header: string | null): boolean {
  if (!header) return false;
  const want = Buffer.from(twilioSignature(authToken, url, params));
  const got = Buffer.from(header);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Handle an inbound text. Only STOP-type words do anything (Twilio replies to the sender itself). */
export async function handleInboundSms(from: string, body: string, now = Date.now()): Promise<"opted_out" | "ignored"> {
  if (!isStopWord(body)) return "ignored";
  await optOutPhone(from, now);
  return "opted_out";
}

// ---------- Overage billing ----------

/**
 * Worker, early each month: invoice last month's texts beyond the plan's
 * included ones, once per org (usage doc gets billedAt).
 */
export async function billSmsOverage(now = Date.now()) {
  const last = usageMonth(new Date(now).setUTCDate(0));
  const docs = await firestore().collectionGroup("usage").where("month", "==", last).get();
  let billed = 0;
  for (const d of docs.docs) {
    const u = d.data() as SmsUsage;
    if (u.billedAt) continue;
    const orgId = d.ref.parent.parent!.id;
    const org = (await refs.org(orgId).get()).data() as Org | undefined;
    const ent = entitlementsFor(org, now);
    const extra = smsOverage(u.smsSent ?? 0, ent.smsIncluded);
    if (extra <= 0 || !org?.stripeCustomerId || !process.env.STRIPE_SECRET_KEY) {
      await d.ref.update({ billedAt: now, overage: extra, invoiced: false });
      continue;
    }
    const { stripe } = await import("./billing");
    const s = stripe();
    const invoice = await s.invoices.create({ customer: org.stripeCustomerId, collection_method: "charge_automatically", auto_advance: true, pending_invoice_items_behavior: "exclude", metadata: { sv_sms_month: last, sv_org: orgId } }, { idempotencyKey: `sv-sms-inv-${orgId}-${last}` });
    await s.invoiceItems.create({ customer: org.stripeCustomerId, invoice: invoice.id, amount: extra * SMS_OVERAGE_CENTS, currency: "usd", description: `${extra} text messages beyond your plan in ${last} (${SMS_OVERAGE_CENTS}¢ each)`, tax_behavior: "exclusive" }, { idempotencyKey: `sv-sms-item-${orgId}-${last}` });
    await s.invoices.finalizeInvoice(invoice.id!, { auto_advance: true });
    await d.ref.update({ billedAt: now, overage: extra, invoiced: true, invoiceId: invoice.id });
    billed++;
  }
  return { month: last, orgs: docs.size, billed };
}

/** Whether a page's public subscribe form should offer text alerts. */
export async function smsOffered(orgId: string, now = Date.now()): Promise<boolean> {
  if (!smsConfigured()) return false;
  const org = (await refs.org(orgId).get()).data() as Org | undefined;
  return hasFeature(entitlementsFor(org, now), "sms");
}
