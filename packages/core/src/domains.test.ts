import { describe, expect, it } from "vitest";
import { isApex, normalizeHostname, ownershipRecord, txtMatches } from "./domains";

describe("normalizeHostname", () => {
  it("cleans up what people paste", () => {
    expect(normalizeHostname(" https://Status.Acme.com/ ")).toBe("status.acme.com");
    expect(normalizeHostname("status.acme.com.")).toBe("status.acme.com");
    expect(normalizeHostname("status.acme.co.uk:443/x")).toBe("status.acme.co.uk");
  });
  it("rejects junk, IPs and reserved hosts", () => {
    expect(() => normalizeHostname("")).toThrow();
    expect(() => normalizeHostname("localhost")).toThrow();
    expect(() => normalizeHostname("1.2.3.4")).toThrow(/IP/);
    expect(() => normalizeHostname("bad_label.acme.com")).toThrow(/valid/);
    expect(() => normalizeHostname("-x.acme.com")).toThrow();
    expect(() => normalizeHostname("x.systemvigil--p.us-east4.hosted.app")).toThrow(/can't be used/);
    expect(() => normalizeHostname("acme.status.systemvigil.com", ["status.systemvigil.com"])).toThrow(/can't be used/);
    expect(() => normalizeHostname("acme.123")).toThrow(/top-level/);
  });
});

describe("ownership TXT", () => {
  it("builds and matches the record, including split chunks", () => {
    const r = ownershipRecord({ hostname: "status.acme.com", token: "abc123" });
    expect(r).toEqual({ type: "TXT", name: "_systemvigil.status.acme.com", value: "systemvigil-verify=abc123" });
    expect(txtMatches([["v=spf1"], ["systemvigil-", "verify=abc123"]], "abc123")).toBe(true);
    expect(txtMatches([["systemvigil-verify=nope"]], "abc123")).toBe(false);
  });
  it("spots apex domains", () => {
    expect(isApex("acme.com")).toBe(true);
    expect(isApex("status.acme.com")).toBe(false);
  });
});
