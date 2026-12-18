/**
 * Subscriber compliance: consent evidence, exports and erasure requests.
 */

export const CONSENT_METHODS = ["web_form", "sms_form", "import_confirmed", "import_vouched", "api"] as const;
export type ConsentMethod = (typeof CONSENT_METHODS)[number];

export const CONSENT_METHOD_LABELS: Record<ConsentMethod, string> = {
  web_form: "Signed up on the status page (email confirmed)",
  sms_form: "Signed up on the status page (code confirmed)",
  import_confirmed: "Imported, then confirmed by email",
  import_vouched: "Imported without confirmation (team vouched for consent)",
  api: "Added through the API",
};

/** Evidence of how and when someone agreed to updates. */
export interface Consent {
  method: ConsentMethod;
  /** What the person saw and agreed to, verbatim. */
  wording: string;
  requestedAt: number;
  requestIp?: string | null;
  userAgent?: string | null;
  confirmedAt?: number | null;
  confirmIp?: string | null;
  /** Team member who imported, for imports. */
  by?: string | null;
}

/** Unconfirmed sign-ups are deleted after this long. */
export const UNCONFIRMED_TTL_DAYS = 7;

export const EMAIL_CONSENT_WORDING = (pageName: string) => `Email me when ${pageName} has an incident or scheduled maintenance. I can unsubscribe at any time.`;
export const SMS_CONSENT_WORDING = (pageName: string) =>
  `I agree to receive status alert texts from ${pageName}. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help.`;

/** First address in X-Forwarded-For (or the direct peer), trimmed for storage. */
export function clientIp(forwardedFor: string | null | undefined, fallback?: string | null): string | null {
  const first = (forwardedFor ?? "").split(",")[0]!.trim();
  const v = first || fallback || "";
  return /^[0-9a-fA-F:.]{2,45}$/.test(v) ? v : null;
}

const CSV_RISKY = /^[=+\-@\t\r]/;

/** One CSV cell: quoted, and neutralized against spreadsheet formula injection. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (CSV_RISKY.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Normalize an erasure request target: email lowercased, phone to +1XXXXXXXXXX when it looks like one. */
export function erasureTarget(input: string): { channel: "email" | "sms"; target: string } {
  const v = input.trim();
  if (v.includes("@")) {
    const e = v.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new Error("Enter an email address or phone number");
    return { channel: "email", target: e };
  }
  const d = v.replace(/[^\d+]/g, "");
  const digits = d.replace(/\D/g, "");
  if (digits.length === 10) return { channel: "sms", target: `+1${digits}` };
  if (digits.length === 11 && digits.startsWith("1")) return { channel: "sms", target: `+${digits}` };
  if (d.startsWith("+") && digits.length >= 8 && digits.length <= 15) return { channel: "sms", target: `+${digits}` };
  throw new Error("Enter an email address or phone number");
}

/** Postal address for email footers (CAN-SPAM): a few lines, no markup. */
export function normalizeMailingAddress(input: string): string {
  const v = input.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join(", ");
  if (v.length > 300) throw new Error("Keep the address under 300 characters");
  if (/[<>]/.test(v)) throw new Error("Use plain text for the address");
  return v;
}
