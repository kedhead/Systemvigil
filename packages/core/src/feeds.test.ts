import { describe, expect, it } from "vitest";
import { daysSinceLastIncident, renderAtom, renderBadgeSvg, renderIcs, renderRss, type FeedItem } from "./feeds";

const T = Date.UTC(2026, 11, 17, 12);
const meta = { pageName: "Acme & Co", pageUrl: "https://x.test/s/acme", feedUrl: "https://x.test/s/acme/feed.rss", updatedAt: T, host: "x.test" };
const items: FeedItem[] = [
  { kind: "incident", id: "i1", title: "API <down>", url: "https://x.test/s/acme/incidents/i1", at: T - 3600_000, updatedAt: T, status: "resolved",
    updates: [{ at: T, label: "Resolved", message: "Fixed.\nAll good" }, { at: T - 3600_000, label: "Investigating", message: "Looking" }] },
  { kind: "maintenance", id: "m1", title: "DB upgrade, phase 1; part A", url: "https://x.test/s/acme/maintenance/m1", at: T + 86400_000, updatedAt: T, status: "scheduled",
    window: { start: T + 86400_000, end: T + 90000_000 }, updates: [{ at: T, label: "Scheduled", message: "We will upgrade the primary database cluster to the next major version. Expect brief read-only periods." }] },
];

describe("feeds", () => {
  it("builds escaped RSS", () => {
    const x = renderRss(meta, items);
    expect(x).toContain("<title>Acme &amp; Co status</title>");
    expect(x).toContain("<title>API &lt;down&gt; [Resolved]</title>");
    expect(x).toContain("<title>Maintenance: DB upgrade, phase 1; part A [Scheduled]</title>");
    expect(x).toContain("&lt;br&gt;All good");
    expect(x).not.toMatch(/<down>/);
  });

  it("builds Atom", () => {
    const x = renderAtom(meta, items);
    expect(x).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(x).toContain("<updated>2026-12-17T12:00:00.000Z</updated>");
    expect(x.match(/<entry>/g)).toHaveLength(2);
  });

  it("builds an iCalendar with only maintenance, escaped and folded", () => {
    const x = renderIcs(meta, items);
    expect(x.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(x.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(x).toContain("SUMMARY:DB upgrade\\, phase 1\\; part A");
    expect(x).toContain("DTSTART:20261218T120000Z");
    expect(x).toContain("UID:maintenance-m1@x.test");
    for (const line of x.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });

  it("makes a badge per status and escapes the label", () => {
    const svg = renderBadgeSvg("major_outage", { label: "<api>" });
    expect(svg).toContain("major outage");
    expect(svg).toContain("#dc2626");
    expect(svg).toContain("&lt;api&gt;");
    expect(renderBadgeSvg("operational")).toContain(">status<");
  });

  it("counts days since the last incident", () => {
    expect(daysSinceLastIncident(null, T)).toBeNull();
    expect(daysSinceLastIncident({ createdAt: T - 10, resolvedAt: null }, T)).toBe(0);
    expect(daysSinceLastIncident({ createdAt: 0, resolvedAt: T - 3.5 * 86400_000 }, T)).toBe(3);
  });
});
