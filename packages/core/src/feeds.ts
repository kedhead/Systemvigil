/**
 * Public feeds and embeds for a status page: RSS 2.0, Atom 1.0, iCalendar and
 * an SVG status badge. Pure string builders so they're easy to test.
 */
import { STATUS_LABELS, type ComponentStatus, type IncidentStatus, type MaintenanceStatus } from "./types";

export interface FeedItem {
  kind: "incident" | "maintenance";
  id: string;
  title: string;
  /** Link to the item on the public page. */
  url: string;
  /** When it started (incident created / maintenance scheduled start). */
  at: number;
  updatedAt: number;
  status: IncidentStatus | MaintenanceStatus;
  /** Newest first. */
  updates: Array<{ at: number; label: string; message: string }>;
  /** Maintenance only. */
  window?: { start: number; end: number };
}

export interface FeedMeta {
  pageName: string;
  pageUrl: string;
  feedUrl: string;
  updatedAt: number;
}

const XML_ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
export const xml = (s: string) => s.replace(/[&<>"']/g, (c) => XML_ESC[c]!);
// Strip characters XML 1.0 forbids (control chars other than tab/newline/CR).
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");

const STATUS_WORD: Record<string, string> = {
  investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved",
  scheduled: "Scheduled", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled",
};
export const statusWord = (s: string) => STATUS_WORD[s] ?? s;

function itemHtml(it: FeedItem): string {
  const parts: string[] = [];
  if (it.window) {
    parts.push(`<p><strong>Scheduled:</strong> ${xml(new Date(it.window.start).toUTCString())} to ${xml(new Date(it.window.end).toUTCString())}</p>`);
  }
  for (const u of it.updates) {
    parts.push(`<p><small>${xml(new Date(u.at).toUTCString())}</small><br><strong>${xml(u.label)}</strong> - ${xml(clean(u.message)).replace(/\n/g, "<br>")}</p>`);
  }
  return parts.join("");
}

const itemTitle = (it: FeedItem) => `${it.kind === "maintenance" ? "Maintenance: " : ""}${it.title} [${statusWord(it.status)}]`;

export function renderRss(meta: FeedMeta, items: FeedItem[]): string {
  const body = items
    .map(
      (it) => `    <item>
      <title>${xml(clean(itemTitle(it)))}</title>
      <link>${xml(it.url)}</link>
      <guid isPermaLink="false">${xml(`${it.kind}:${it.id}:${it.updatedAt}`)}</guid>
      <pubDate>${new Date(it.updatedAt).toUTCString()}</pubDate>
      <category>${it.kind}</category>
      <description>${xml(itemHtml(it))}</description>
    </item>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xml(clean(meta.pageName))} status</title>
    <link>${xml(meta.pageUrl)}</link>
    <atom:link href="${xml(meta.feedUrl)}" rel="self" type="application/rss+xml"/>
    <description>Incidents and maintenance for ${xml(clean(meta.pageName))}</description>
    <lastBuildDate>${new Date(meta.updatedAt).toUTCString()}</lastBuildDate>
    <ttl>5</ttl>
${body}
  </channel>
</rss>
`;
}

export function renderAtom(meta: FeedMeta, items: FeedItem[]): string {
  const iso = (ms: number) => new Date(ms).toISOString();
  const body = items
    .map(
      (it) => `  <entry>
    <id>${xml(`${meta.pageUrl}#${it.kind}-${it.id}`)}</id>
    <title>${xml(clean(itemTitle(it)))}</title>
    <link href="${xml(it.url)}"/>
    <published>${iso(it.at)}</published>
    <updated>${iso(it.updatedAt)}</updated>
    <category term="${it.kind}"/>
    <content type="html">${xml(itemHtml(it))}</content>
  </entry>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <id>${xml(meta.pageUrl)}</id>
  <title>${xml(clean(meta.pageName))} status</title>
  <link href="${xml(meta.pageUrl)}"/>
  <link rel="self" href="${xml(meta.feedUrl)}"/>
  <updated>${iso(meta.updatedAt)}</updated>
  <author><name>${xml(clean(meta.pageName))}</name></author>
${body}
</feed>
`;
}

// ---------- iCalendar (RFC 5545) ----------

const icsEsc = (s: string) => clean(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Fold lines to 75 octets as RFC 5545 asks (continuation lines start with a space). */
const utf8 = new TextEncoder();
const byteLen = (s: string) => utf8.encode(s).length;

function fold(line: string): string {
  if (byteLen(line) <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let curLen = 0;
  for (const ch of line) {
    const n = byteLen(ch);
    if (curLen + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      curLen = 0;
    }
    cur += ch;
    curLen += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function renderIcs(meta: FeedMeta & { host: string }, items: FeedItem[]): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//System Vigil//Status page//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEsc(`${meta.pageName} maintenance`)}`,
    "X-PUBLISHED-TTL:PT1H",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
  ];
  for (const it of items) {
    if (it.kind !== "maintenance" || !it.window) continue;
    const desc = [it.updates.at(-1)?.message ?? "", `Details: ${it.url}`].filter(Boolean).join("\n\n");
    lines.push(
      "BEGIN:VEVENT",
      `UID:maintenance-${it.id}@${meta.host}`,
      `DTSTAMP:${icsDate(it.updatedAt)}`,
      `LAST-MODIFIED:${icsDate(it.updatedAt)}`,
      `DTSTART:${icsDate(it.window.start)}`,
      `DTEND:${icsDate(it.window.end)}`,
      `SUMMARY:${icsEsc(`${it.status === "cancelled" ? "Cancelled: " : ""}${it.title}`)}`,
      `DESCRIPTION:${icsEsc(desc)}`,
      `URL:${icsEsc(it.url)}`,
      `STATUS:${it.status === "cancelled" ? "CANCELLED" : "CONFIRMED"}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// ---------- Badge ----------

export const BADGE_COLORS: Record<ComponentStatus, string> = {
  operational: "#16a34a",
  maintenance: "#2563eb",
  degraded: "#ca8a04",
  partial_outage: "#ea580c",
  major_outage: "#dc2626",
};

export const BADGE_TEXT: Record<ComponentStatus, string> = {
  operational: "operational",
  maintenance: "maintenance",
  degraded: "degraded",
  partial_outage: "partial outage",
  major_outage: "major outage",
};

/** Rough Verdana 11px width, close enough for a badge. */
function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += /[ilj.,:;|!'1]/.test(ch) ? 3.5 : /[mwMW@]/.test(ch) ? 10 : /[A-Z0-9]/.test(ch) ? 7.5 : 6.6;
  return Math.ceil(w);
}

/** A shields-style "label | status" badge. */
export function renderBadgeSvg(status: ComponentStatus, opts: { label?: string; style?: "flat" | "square" } = {}): string {
  const label = clean(opts.label ?? "status").slice(0, 40) || "status";
  const value = BADGE_TEXT[status];
  const lw = textWidth(label) + 12;
  const vw = textWidth(value) + 12;
  const w = lw + vw;
  const r = opts.style === "square" ? 0 : 3;
  const title = `${label}: ${STATUS_LABELS[status]}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${xml(title)}">
  <title>${xml(title)}</title>
  <linearGradient id="g" x2="0" y2="100%"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-opacity=".12"/></linearGradient>
  <clipPath id="c"><rect width="${w}" height="20" rx="${r}" fill="#fff"/></clipPath>
  <g clip-path="url(#c)">
    <rect width="${lw}" height="20" fill="#555"/>
    <rect x="${lw}" width="${vw}" height="20" fill="${BADGE_COLORS[status]}"/>
    <rect width="${w}" height="20" fill="url(#g)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
    <text x="${lw / 2}" y="15" fill="#010101" fill-opacity=".3">${xml(label)}</text>
    <text x="${lw / 2}" y="14">${xml(label)}</text>
    <text x="${lw + vw / 2}" y="15" fill="#010101" fill-opacity=".3">${xml(value)}</text>
    <text x="${lw + vw / 2}" y="14">${xml(value)}</text>
  </g>
</svg>
`;
}

/** Whole days since the last public incident ended (or started, if still open). null = none on record. */
export function daysSinceLastIncident(lastIncident: { createdAt: number; resolvedAt?: number | null } | null, now = Date.now()): number | null {
  if (!lastIncident) return null;
  if (!lastIncident.resolvedAt) return 0;
  return Math.max(0, Math.floor((now - lastIncident.resolvedAt) / 86_400_000));
}
