/** Browser-safe IPv4/IPv6 literal check (node:net isn't available in client bundles). */
export function isIP(s: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return s.split(".").every((p) => Number(p) <= 255);
  return s.includes(":") && /^[0-9a-f:.]+$/i.test(s.replace(/^\[|\]$/g, ""));
}
