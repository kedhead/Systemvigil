import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { MAX_API_KEYS, formatApiKey, parseApiKey, type ApiKey, type ApiScope } from "@systemvigil/core";
import { refs, withId } from "./refs";

const ALNUM = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
function randomId(n = 20): string {
  const bytes = randomBytes(n);
  return Array.from(bytes, (b) => ALNUM[b % ALNUM.length]).join("");
}
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Keys for one org, newest first. Revoked keys are kept for the record. */
export async function listApiKeys(orgId: string): Promise<ApiKey[]> {
  const snap = await refs.apiKeys().where("orgId", "==", orgId).get();
  return snap.docs.map((d) => withId<ApiKey>(d)).sort((a, b) => b.createdAt - a.createdAt);
}

/** Returns the full key. It is shown to the user once and only its hash is stored. */
export async function createApiKey(
  s: { orgId: string; pageId: string; uid: string; email: string },
  input: { name: string; scope: ApiScope },
  now = Date.now(),
): Promise<{ id: string; key: string }> {
  const active = (await listApiKeys(s.orgId)).filter((k) => !k.revokedAt);
  if (active.length >= MAX_API_KEYS) throw new Error(`You can have up to ${MAX_API_KEYS} active keys. Revoke one you no longer use.`);
  const id = randomId();
  const secret = randomBytes(32).toString("base64url");
  const key = formatApiKey(id, secret);
  const doc: Omit<ApiKey, "id"> = {
    orgId: s.orgId, pageId: s.pageId, name: input.name, scope: input.scope,
    hash: sha256(secret), hint: `${key.slice(0, 10)}…${key.slice(-4)}`,
    createdBy: s.uid, createdByEmail: s.email, createdAt: now, lastUsedAt: null, revokedAt: null,
  };
  await refs.apiKeys().doc(id).create(doc);
  return { id, key };
}

export async function revokeApiKey(orgId: string, id: string, now = Date.now()): Promise<ApiKey | null> {
  const ref = refs.apiKeys().doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const k = withId<ApiKey>(snap);
  if (k.orgId !== orgId) return null;
  if (!k.revokedAt) await ref.update({ revokedAt: now });
  return k;
}

/** Look up and check a raw key. Returns null for anything that isn't a live key. */
export async function authenticateApiKey(raw: string | null, now = Date.now()): Promise<ApiKey | null> {
  const parsed = parseApiKey(raw);
  if (!parsed) return null;
  const snap = await refs.apiKeys().doc(parsed.id).get();
  if (!snap.exists) return null;
  const k = withId<ApiKey>(snap);
  const a = Buffer.from(sha256(parsed.secret), "hex");
  const b = Buffer.from(k.hash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b) || k.revokedAt) return null;
  // Write "last used" at most once a minute per key.
  if (!k.lastUsedAt || now - k.lastUsedAt > 60_000) await snap.ref.update({ lastUsedAt: now }).catch(() => undefined);
  return k;
}
