/**
 * Posting to X with the customer's own app keys (OAuth 1.0a user context).
 * Customers bring their own X developer app, so API usage is billed to them.
 */
import { createHmac, randomBytes } from "node:crypto";
import { X_POST_URL, type XCredentials } from "@systemvigil/core";

const TIMEOUT_MS = 8000;
/** Test hook: point at a fake X API. Never set in production. */
const base = () => (process.env.X_API_BASE ?? "https://api.x.com").replace(/\/+$/, "");
const postUrl = () => X_POST_URL.replace("https://api.x.com", base());

/** RFC 3986 percent-encoding, as OAuth 1.0a requires. */
export const oauthEncode = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * Authorization header for one request. `params` are the query string and any
 * form-encoded body fields (a JSON body is not signed).
 */
export function oauth1Header(
  method: string,
  url: string,
  creds: XCredentials,
  params: Record<string, string> = {},
  nonce = randomBytes(16).toString("hex"),
  timestamp = Math.floor(Date.now() / 1000).toString(),
): string {
  const oauth: Record<string, string> = {
    oauth_consumer_key: creds.apiKey,
    oauth_nonce: nonce,
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: timestamp,
    oauth_token: creds.accessToken,
    oauth_version: "1.0",
  };
  const all = { ...params, ...oauth };
  const paramString = Object.keys(all)
    .map((k) => [oauthEncode(k), oauthEncode(all[k]!)] as const)
    .sort(([a, av], [b, bv]) => (a === b ? (av < bv ? -1 : 1) : a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const baseString = `${method.toUpperCase()}&${oauthEncode(url)}&${oauthEncode(paramString)}`;
  const key = `${oauthEncode(creds.apiSecret)}&${oauthEncode(creds.accessSecret)}`;
  oauth.oauth_signature = createHmac("sha1", key).update(baseString).digest("base64");
  return `OAuth ${Object.keys(oauth).sort().map((k) => `${oauthEncode(k)}="${oauthEncode(oauth[k]!)}"`).join(", ")}`;
}

export interface XResult {
  ok: boolean;
  status: number | null;
  error: string | null;
}

async function call(method: "GET" | "POST", url: string, creds: XCredentials, body?: unknown): Promise<XResult & { json?: unknown }> {
  const u = new URL(url);
  const params = Object.fromEntries(u.searchParams);
  const signedUrl = `${u.origin}${u.pathname}`;
  try {
    const res = await fetch(url, {
      method,
      headers: {
        authorization: oauth1Header(method, signedUrl, creds, params),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text().catch(() => "");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
    if (res.ok) return { ok: true, status: res.status, error: null, json };
    return { ok: false, status: res.status, error: xError(res.status, json, text) };
  } catch (e) {
    const msg = e instanceof Error ? (e.name === "TimeoutError" ? `X didn't answer within ${TIMEOUT_MS / 1000}s` : e.message) : String(e);
    return { ok: false, status: null, error: msg };
  }
}

/** Turn X's error body into one readable line. */
function xError(status: number, json: unknown, text: string): string {
  const j = json as { detail?: string; title?: string; errors?: Array<{ message?: string }> } | undefined;
  const detail = j?.detail ?? j?.errors?.[0]?.message ?? j?.title ?? text.slice(0, 160);
  const hint =
    status === 401 ? " Check the four keys, and that the access token was made after giving the app Read and write permission." :
    status === 403 && /duplicate/i.test(detail) ? "" :
    status === 403 ? " The app may lack Read and write permission, or your X API plan doesn't allow posting." :
    status === 402 ? " Add credits to your X developer account." :
    status === 429 ? " Your X API rate or usage limit was reached." : "";
  return `X said HTTP ${status}${detail ? `: ${detail}` : ""}.${hint}`;
}

/** Check the keys and find the account's @handle. Posts nothing. */
export async function xVerify(creds: XCredentials): Promise<{ ok: true; handle: string } | { ok: false; error: string; status: number | null }> {
  const r = await call("GET", `${base()}/2/users/me`, creds);
  if (!r.ok) return { ok: false, error: r.error ?? "Couldn't reach X", status: r.status };
  const handle = (r.json as { data?: { username?: string } } | undefined)?.data?.username;
  return handle ? { ok: true, handle } : { ok: false, error: "X didn't return the account name", status: r.status };
}

export async function xPost(creds: XCredentials, text: string): Promise<XResult> {
  const r = await call("POST", postUrl(), creds, { text });
  return { ok: r.ok, status: r.status, error: r.error };
}
