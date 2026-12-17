import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/** Private, loopback, link-local, CGNAT and metadata addresses (SSRF guard). */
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

/** Throws unless the URL's host resolves only to public addresses. ALLOW_PRIVATE_CHECKS=1 skips it (local dev). */
export async function assertPublicHost(url: URL): Promise<void> {
  if (process.env.ALLOW_PRIVATE_CHECKS === "1") return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "metadata.google.internal" || host.endsWith(".internal") || host === "localhost") throw new Error("Blocked host");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (addrs.length === 0 || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("Blocked private address");
}
