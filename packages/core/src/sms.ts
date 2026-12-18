/**
 * SMS notifications. Pure parts: phone numbers, message text and segment
 * counting, codes, usage maths. Sending lives in db.
 */
import type { EventKind } from "./types";

/** Price per text beyond the plan's included ones, in US cents. */
export const SMS_OVERAGE_CENTS = 3;
/** Safety cap: texts beyond the included ones per org per month. */
export const SMS_MONTHLY_OVERAGE_CAP = 2000;
export const SMS_CODE_TTL_MS = 10 * 60_000;
export const SMS_CODE_MAX_ATTEMPTS = 5;
/** Codes sent per page per hour, to stop SMS pumping through the subscribe form. */
export const SMS_CODES_PER_PAGE_PER_HOUR = 30;

/**
 * US and Canada (+1) only for now. Accepts "(415) 555-0123", "415.555.0123",
 * "+1 415 555 0123" and returns E.164 (+14155550123).
 */
export function normalizePhone(input: string): string {
  const raw = input.trim();
  if (raw.startsWith("+") && !raw.startsWith("+1")) throw new Error("Text alerts are available for US and Canadian numbers only");
  let d = raw.replace(/[^\d]/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) throw new Error("Enter a 10-digit US or Canadian mobile number");
  // NANP: area code and exchange can't start with 0 or 1; N11 codes are services.
  if (/^[01]/.test(d) || /^[01]/.test(d.slice(3)) || /^\d11/.test(d)) throw new Error("That isn't a valid US or Canadian number");
  return `+1${d}`;
}

/** +14155550123 -> (415) 555-0123 */
export function formatPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

/** Last 4 digits only, for lists and logs. */
export function maskPhone(e164: string): string {
  return `•••-•••-${e164.slice(-4)}`;
}

// GSM 03.38 basic set (plus the extension table, which costs 2).
const GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM_EXT = "^{}\\[~]|€";

/** Swap typographic characters for plain ones so the text stays GSM-7 (160 per segment, not 70). */
export function toGsmFriendly(s: string): string {
  return s
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/[\u00A0\u2009\u202F]/g, " ")
    .replace(/\u2022/g, "*");
}

export function smsSegments(text: string): { encoding: "GSM-7" | "UCS-2"; units: number; segments: number } {
  let gsm = true;
  let units = 0;
  for (const ch of text) {
    if (GSM.includes(ch)) units += 1;
    else if (GSM_EXT.includes(ch)) units += 2;
    else gsm = false;
  }
  if (!gsm) {
    const n = [...text].reduce((a, ch) => a + (ch.codePointAt(0)! > 0xffff ? 2 : 1), 0);
    return { encoding: "UCS-2", units: n, segments: n <= 70 ? 1 : Math.ceil(n / 67) };
  }
  return { encoding: "GSM-7", units, segments: units <= 160 ? 1 : Math.ceil(units / 153) };
}

const HEAD: Record<EventKind, string> = {
  "incident.created": "New incident",
  "incident.updated": "Update",
  "incident.resolved": "Resolved",
  "maintenance.scheduled": "Maintenance scheduled",
  "maintenance.started": "Maintenance started",
  "maintenance.completed": "Maintenance done",
};

/**
 * One text, at most 2 segments: "[Acme] New incident: Login errors (Investigating) https://… Reply STOP to opt out".
 * The title is cut to fit; the link and opt-out line always stay.
 */
export function smsText(e: { kind: EventKind; pageName: string; title: string; status: string; url: string }): string {
  const tail = ` ${e.url} Reply STOP to opt out`;
  const head = toGsmFriendly(`[${e.pageName.slice(0, 40)}] ${HEAD[e.kind]}: `);
  const status = e.kind === "incident.updated" ? ` (${toGsmFriendly(e.status)})` : "";
  let title = toGsmFriendly(e.title.replace(/\s+/g, " ").trim());
  if (smsSegments(`${head}${title}${status}${tail}`).segments > 2) {
    while (title.length > 1 && smsSegments(`${head}${title}...${status}${tail}`).segments > 2) title = title.slice(0, -1);
    title = `${title.trimEnd()}...`;
  }
  return `${head}${title}${status}${tail}`;
}

export function codeText(pageName: string, code: string): string {
  return toGsmFriendly(`${code} is your code to confirm text alerts from ${pageName.slice(0, 40)}. It expires in 10 minutes.`);
}

/** Month key for usage, UTC: "2026-12". */
export function usageMonth(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

export function smsOverage(sent: number, included: number): number {
  return Math.max(0, sent - included);
}

/** May this org send `n` more texts this month? */
export function smsAllowed(sentThisMonth: number, included: number, n = 1): boolean {
  return sentThisMonth + n <= included + SMS_MONTHLY_OVERAGE_CAP;
}

/** Inbound keywords that mean "stop texting me" (CTIA list). */
export const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "OPTOUT", "REVOKE"]);
export function isStopWord(body: string): boolean {
  return STOP_WORDS.has(body.trim().toUpperCase().replace(/[^A-Z]/g, ""));
}
