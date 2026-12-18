import { describe, expect, it } from "vitest";
import { codeText, formatPhone, isStopWord, maskPhone, normalizePhone, smsAllowed, smsOverage, smsSegments, smsText } from "./sms";

describe("phones", () => {
  it("normalizes US/CA numbers", () => {
    expect(normalizePhone("(415) 555-0123")).toBe("+14155550123");
    expect(normalizePhone("+1 604.555.0199")).toBe("+16045550199");
    expect(normalizePhone("1-212-555-0100")).toBe("+12125550100");
    expect(formatPhone("+14155550123")).toBe("(415) 555-0123");
    expect(maskPhone("+14155550123")).toBe("•••-•••-0123");
  });
  it("rejects other countries and junk", () => {
    expect(() => normalizePhone("+44 20 7946 0958")).toThrow(/US and Canad/);
    expect(() => normalizePhone("555-0123")).toThrow();
    expect(() => normalizePhone("(011) 555-0123")).toThrow();
    expect(() => normalizePhone("(415) 155-0123")).toThrow();
    expect(() => normalizePhone("911-555-0123")).toThrow();
  });
});

describe("text", () => {
  it("counts segments", () => {
    expect(smsSegments("a".repeat(160))).toMatchObject({ encoding: "GSM-7", segments: 1 });
    expect(smsSegments("a".repeat(161)).segments).toBe(2);
    expect(smsSegments("€".repeat(80)).segments).toBe(1);
    expect(smsSegments("é😀")).toMatchObject({ encoding: "UCS-2" });
  });
  it("builds a short GSM text with link and opt-out", () => {
    const t = smsText({ kind: "incident.created", pageName: "Acme", title: "Login errors — “partial”", status: "Investigating", url: "https://s.acme.com/incidents/1" });
    expect(t).toBe('[Acme] New incident: Login errors - "partial" https://s.acme.com/incidents/1 Reply STOP to opt out');
    expect(smsSegments(t)).toEqual({ encoding: "GSM-7", units: t.length + 2, segments: 1 }); // [ and ] cost 2
  });
  it("cuts long titles to two segments", () => {
    const t = smsText({ kind: "incident.updated", pageName: "Acme", title: "x ".repeat(300), status: "Monitoring", url: "https://s.acme.com/i/1" });
    expect(smsSegments(t).segments).toBeLessThanOrEqual(2);
    expect(t).toContain("...");
    expect(t).toContain("(Monitoring)");
    expect(t.endsWith("https://s.acme.com/i/1 Reply STOP to opt out")).toBe(true);
  });
  it("code text", () => {
    expect(codeText("Acme", "123456")).toMatch(/^123456 is your code/);
  });
});

describe("usage", () => {
  it("overage and cap", () => {
    expect(smsOverage(130, 100)).toBe(30);
    expect(smsOverage(10, 100)).toBe(0);
    expect(smsAllowed(2099, 100)).toBe(true);
    expect(smsAllowed(2100, 100)).toBe(false);
  });
  it("stop words", () => {
    expect(isStopWord(" stop ")).toBe(true);
    expect(isStopWord("Unsubscribe.")).toBe(true);
    expect(isStopWord("start")).toBe(false);
  });
});
