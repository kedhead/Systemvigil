import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Timestamp, FieldValue } from "firebase-admin/firestore";
import {
  INTEGRATION_LABELS,
  MAX_INTEGRATION_FAILURES,
  SAMPLE_EVENT,
  integrationMatches,
  payloadFor,
  xPostText,
  type Integration,
  type XCredentials,
  type IntegrationInput,
  type OutboundEvent,
  type EventKind,
  type IncidentImpact,
} from "@systemvigil/core";
import { recordAudit } from "./audit";
import { assertPublicHost } from "./net";
import { xPost, xVerify } from "./x";
import { refs, withId } from "./refs";

const USER_AGENT = "SystemVigil-Webhooks/1.0 (+https://systemvigil.com)";
const TIMEOUT_MS = 5000;

export async function listIntegrations(orgId: string): Promise<Integration[]> {
  const snap = await refs.integrations(orgId).orderBy("createdAt").get();
  return snap.docs.map((d) => withId<Integration>(d));
}

export function newWebhookSecret(): string {
  return `whsec_${randomBytes(24).toString("base64url")}`;
}

export async function createIntegration(
  orgId: string,
  input: IntegrationInput,
  now = Date.now(),
  x?: { credentials: XCredentials; handle: string },
): Promise<{ id: string; secret: string | null }> {
  const secret = input.type === "webhook" ? newWebhookSecret() : null;
  if (input.type === "x" && !x) throw new Error("Connect an X account first");
  const extra = input.type === "x" ? { xCredentials: x!.credentials, xHandle: x!.handle, audience: "public" as const } : {};
  const ref = await refs.integrations(orgId).add({ ...input, secret, ...extra, enabled: true, failures: 0, lastDelivery: null, createdAt: now, updatedAt: now } satisfies Omit<Integration, "id">);
  return { id: ref.id, secret };
}

export async function updateIntegration(orgId: string, id: string, patch: Partial<IntegrationInput> & { enabled?: boolean }, now = Date.now()) {
  await refs.integrations(orgId).doc(id).update({ ...patch, ...(patch.enabled ? { failures: 0 } : {}), updatedAt: now });
}

export async function rotateWebhookSecret(orgId: string, id: string): Promise<string> {
  const secret = newWebhookSecret();
  await refs.integrations(orgId).doc(id).update({ secret, updatedAt: Date.now() });
  return secret;
}

export async function deleteIntegration(orgId: string, id: string) {
  await refs.integrations(orgId).doc(id).delete();
}

/** Stripe-style signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "t.body">. */
export function signWebhook(secret: string, body: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const v1 = createHmac("sha256", secret).update(`${nowSec}.${body}`).digest("hex");
  return `t=${nowSec},v1=${v1}`;
}

export interface DeliveryResult {
  ok: boolean;
  status: number | null;
  error: string | null;
}

/** POST once, no redirects (a redirect could point somewhere private). */
async function post(url: string, body: string, headers: Record<string, string>): Promise<DeliveryResult> {
  try {
    await assertPublicHost(new URL(url));
    const res = await fetch(url, {
      method: "POST",
      body,
      headers: { "content-type": "application/json", "user-agent": USER_AGENT, ...headers },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Read a little of the body so the connection can be reused, and for Slack's error text.
    const text = (await res.text().catch(() => "")).slice(0, 200);
    if (res.status >= 200 && res.status < 300) return { ok: true, status: res.status, error: null };
    return { ok: false, status: res.status, error: `HTTP ${res.status}${text ? `: ${text}` : ""}` };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" ? `No answer within ${TIMEOUT_MS / 1000}s` : e.message) : String(e);
    return { ok: false, status: null, error: msg };
  }
}

const retryable = (r: DeliveryResult) => !r.ok && (r.status === null || r.status === 429 || r.status >= 500);

/** Send one event to one integration, with one retry for network errors, 429 and 5xx. */
export async function deliver(i: Pick<Integration, "type" | "url" | "secret" | "xCredentials">, event: OutboundEvent): Promise<DeliveryResult & { deliveryId: string }> {
  const deliveryId = randomUUID();
  if (i.type === "x") {
    // Internal updates never go to a public X account, whatever the settings say.
    if (event.internal) return { ok: false, status: null, error: "Internal update not posted to X", deliveryId };
    if (!i.xCredentials) return { ok: false, status: null, error: "X account keys are missing. Delete and reconnect it.", deliveryId };
    const text = xPostText(event);
    let r = await xPost(i.xCredentials, text);
    // One retry for network errors and 5xx (not 429: that won't clear in a second).
    if (!r.ok && (r.status === null || r.status >= 500)) {
      await new Promise((ok) => setTimeout(ok, 1000));
      r = await xPost(i.xCredentials, text);
    }
    return { ...r, deliveryId };
  }
  const body = JSON.stringify(payloadFor(i.type, event, deliveryId));
  const headers: Record<string, string> =
    i.type === "webhook"
      ? { "x-systemvigil-event": event.kind, "x-systemvigil-delivery": deliveryId, ...(i.secret ? { "x-systemvigil-signature": signWebhook(i.secret, body) } : {}) }
      : {};
  let r = await post(i.url, body, headers);
  if (retryable(r)) {
    await new Promise((ok) => setTimeout(ok, 1000));
    if (i.type === "webhook" && i.secret) headers["x-systemvigil-signature"] = signWebhook(i.secret, body);
    r = await post(i.url, body, headers);
  }
  return { ...r, deliveryId };
}

async function recordResult(orgId: string, i: Integration, r: DeliveryResult, now: number) {
  const failures = r.ok ? 0 : (i.failures ?? 0) + 1;
  const pause = !r.ok && failures >= MAX_INTEGRATION_FAILURES;
  await refs.integrations(orgId).doc(i.id).update({
    lastDelivery: { at: now, ok: r.ok, status: r.status, error: r.error },
    failures,
    ...(pause ? { enabled: false } : {}),
  });
  if (pause) {
    await recordAudit(orgId, {
      actorUid: null, actorEmail: null, via: "system", at: now, action: "integration.paused",
      target: { type: "integration", id: i.id, name: i.name }, details: { reason: `${failures} failed deliveries in a row`, lastError: r.error },
    });
  }
}

/** Fan an event out to every matching integration. Never throws. Returns how many were reached. */
export async function deliverToIntegrations(
  orgId: string,
  pageId: string,
  e: OutboundEvent & { componentIds: string[]; toSubscribers: boolean },
  groupOf: ReadonlyMap<string, string | null | undefined>,
  allowed: (type: Integration["type"]) => boolean,
  now = Date.now(),
): Promise<{ delivered: number; failed: number }> {
  const all = await listIntegrations(orgId);
  const targets = all.filter(
    (i) => allowed(i.type) && integrationMatches(i, { kind: e.kind as EventKind, impact: e.impact as IncidentImpact, componentIds: e.componentIds, internal: e.internal, toSubscribers: e.toSubscribers }, groupOf),
  );
  if (!targets.length) return { delivered: 0, failed: 0 };
  const expiresAt = Timestamp.fromMillis(now + 90 * 86_400_000);
  const results = await Promise.all(
    targets.map(async (i) => {
      const r = await deliver(i, e);
      await recordResult(orgId, i, r, now).catch(() => undefined);
      await refs.notifications().add({
        orgId, pageId, kind: e.kind, refId: e.id, channel: i.type, audience: i.audience, via: "integration", integrationId: i.id,
        recipientId: i.id, to: INTEGRATION_LABELS[i.type], status: r.ok ? "sent" : "failed", error: r.error, deliveryId: r.deliveryId, createdAt: now, expiresAt,
      }).catch(() => undefined);
      return r.ok;
    }),
  );
  const delivered = results.filter(Boolean).length;
  return { delivered, failed: results.length - delivered };
}

/** "Send test" from the dashboard. */
export async function sendTest(orgId: string, id: string, page: OutboundEvent["page"], now = Date.now()): Promise<DeliveryResult> {
  const snap = await refs.integrations(orgId).doc(id).get();
  if (!snap.exists) throw new Error("Integration not found");
  const i = withId<Integration>(snap);
  // X: check the keys instead of posting a test to a public account.
  const r: DeliveryResult = i.type === "x"
    ? await (async () => {
        if (!i.xCredentials) return { ok: false, status: null, error: "X account keys are missing" };
        const v = await xVerify(i.xCredentials);
        if (v.ok && v.handle !== i.xHandle) await snap.ref.update({ xHandle: v.handle });
        return v.ok ? { ok: true, status: 200, error: null } : { ok: false, status: v.status, error: v.error };
      })()
    : await deliver(i, SAMPLE_EVENT(page, now));
  await refs.integrations(orgId).doc(id).update({ lastDelivery: { at: now, ok: r.ok, status: r.status, error: r.error }, ...(r.ok ? { failures: 0 } : { failures: FieldValue.increment(1) }) });
  return r;
}
