import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isExpectedResponse, type CheckOutcome, type Monitor } from "@systemvigil/core";

const MAX_BODY = 1_000_000;
const MAX_REDIRECTS = 5;

/** Block checks against private, loopback, link-local and metadata addresses (SSRF guard). */
export function isPrivateAddress(ip: string): boolean {
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

async function assertPublicHost(url: URL) {
  if (process.env.ALLOW_PRIVATE_CHECKS === "1") return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "metadata.google.internal" || host.endsWith(".internal") || host === "localhost") {
    throw new Error("Blocked host");
  }
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("Blocked private address");
}

async function readBody(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < MAX_BODY) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  return Buffer.concat(chunks).toString("utf8");
}

export async function runHttpCheck(
  monitor: Pick<Monitor, "url" | "method" | "timeoutMs" | "expectedStatusMin" | "expectedStatusMax" | "keyword">,
): Promise<CheckOutcome> {
  const started = performance.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), monitor.timeoutMs);
  try {
    let url = new URL(monitor.url);
    let res: Response | undefined;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      await assertPublicHost(url);
      res = await fetch(url, {
        method: monitor.keyword ? "GET" : monitor.method,
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "user-agent": "SystemVigil-Monitor/0.1 (+https://systemvigil.com)" },
      });
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        await res.body?.cancel().catch(() => {});
        url = new URL(loc, url);
        continue;
      }
      break;
    }
    if (!res) throw new Error("No response");
    const body = monitor.keyword ? await readBody(res) : (await res.body?.cancel().catch(() => {}), null);
    const latencyMs = Math.round(performance.now() - started);
    const verdict = isExpectedResponse(monitor, res.status, body);
    return { ok: verdict.ok, statusCode: res.status, latencyMs, error: verdict.error };
  } catch (e) {
    const latencyMs = Math.round(performance.now() - started);
    const msg = ctrl.signal.aborted ? `Timed out after ${monitor.timeoutMs}ms` : e instanceof Error ? (e.cause instanceof Error ? `${e.message}: ${e.cause.message}` : e.message) : String(e);
    return { ok: false, latencyMs, error: msg };
  } finally {
    clearTimeout(timer);
  }
}
