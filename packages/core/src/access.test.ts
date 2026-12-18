import { describe, expect, it } from "vitest";
import { emailAllowed, formatAccessList, isOpenPrivatePath, parseAccessList } from "./access";

describe("parseAccessList", () => {
  it("splits addresses and domains", () => {
    expect(parseAccessList("Ann@Acme.com\n@partner.io, example.org\n\n")).toEqual({ emails: ["ann@acme.com"], domains: ["example.org", "partner.io"] });
  });
  it("rejects junk", () => {
    expect(() => parseAccessList("not an email")).toThrow(/isn't an email/);
    expect(() => parseAccessList("*.acme.com")).toThrow();
  });
  it("round-trips", () => {
    const a = parseAccessList("acme.com\nbob@x.io");
    expect(parseAccessList(formatAccessList(a))).toEqual(a);
  });
});

describe("emailAllowed", () => {
  const a = { emails: ["bob@x.io"], domains: ["acme.com"] };
  it("matches exact addresses and whole domains", () => {
    expect(emailAllowed(a, "BOB@x.io")).toBe(true);
    expect(emailAllowed(a, "ann@acme.com")).toBe(true);
  });
  it("doesn't match subdomains, lookalikes or other addresses", () => {
    expect(emailAllowed(a, "ann@eu.acme.com")).toBe(false);
    expect(emailAllowed(a, "ann@evilacme.com")).toBe(false);
    expect(emailAllowed(a, "ann@acme.com.evil.io")).toBe(false);
    expect(emailAllowed(a, "eve@x.io")).toBe(false);
    expect(emailAllowed(a, "acme.com")).toBe(false);
  });
});

describe("isOpenPrivatePath", () => {
  it("lets sign-in and email-token links through", () => {
    expect(isOpenPrivatePath("/access")).toBe(true);
    expect(isOpenPrivatePath("/access/verify/")).toBe(true);
    expect(isOpenPrivatePath("/unsubscribe/one-click")).toBe(true);
  });
  it("gates everything else", () => {
    expect(isOpenPrivatePath("/")).toBe(false);
    expect(isOpenPrivatePath("")).toBe(false);
    expect(isOpenPrivatePath("/incidents/x")).toBe(false);
    expect(isOpenPrivatePath("/feed.rss")).toBe(false);
    expect(isOpenPrivatePath("/accessx")).toBe(false);
  });
});
