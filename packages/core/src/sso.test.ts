import { describe, expect, it } from "vitest";
import { normalizeSsoDomain, parseCertificates, parseOidc, parseSaml, ssoCoversEmail, ssoRequiredFor, ssoTxtMatches } from "./sso";

const body = "MIIC" + "A".repeat(300);
const pem = `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----`;

describe("sso domains", () => {
  it("normalizes and rejects public mail", () => {
    expect(normalizeSsoDomain("@Acme.com")).toBe("acme.com");
    expect(normalizeSsoDomain("ann@acme.com")).toBe("acme.com");
    expect(() => normalizeSsoDomain("gmail.com")).toThrow(/public email/);
  });
  it("only verified domains cover an address", () => {
    const sso = { domains: [{ domain: "acme.com", token: "t", verified: true }, { domain: "other.io", token: "u", verified: false }] };
    expect(ssoCoversEmail(sso, "Ann@ACME.com")).toBe(true);
    expect(ssoCoversEmail(sso, "bob@other.io")).toBe(false);
    expect(ssoCoversEmail(sso, "eve@eu.acme.com")).toBe(false);
  });
  it("matches TXT records", () => {
    expect(ssoTxtMatches([["systemvigil-sso=", "abc"]], "abc")).toBe(true);
    expect(ssoTxtMatches([["systemvigil-verify=abc"]], "abc")).toBe(false);
  });
});

describe("enforcement", () => {
  const sso = { enabled: true, enforce: true, domains: [{ domain: "acme.com", token: "t", verified: true }] };
  it("applies to non-owners on covered domains", () => {
    expect(ssoRequiredFor(sso, "member", "ann@acme.com")).toBe(true);
    expect(ssoRequiredFor(sso, "admin", "ann@acme.com")).toBe(true);
    expect(ssoRequiredFor(sso, "owner", "ann@acme.com")).toBe(false);
    expect(ssoRequiredFor(sso, "member", "contractor@gmail.com")).toBe(false);
    expect(ssoRequiredFor({ ...sso, enforce: false }, "member", "ann@acme.com")).toBe(false);
  });
});

describe("provider settings", () => {
  it("parses SAML", () => {
    const s = parseSaml({ idpEntityId: "http://www.okta.com/exk1", ssoUrl: "https://acme.okta.com/app/x/sso/saml", certificate: pem });
    expect(s.certificates).toHaveLength(1);
    expect(s.certificates[0]).toMatch(/^-----BEGIN CERTIFICATE-----\nMIIC/);
  });
  it("accepts bare base64 and several PEMs", () => {
    expect(parseCertificates(body)).toHaveLength(1);
    expect(parseCertificates(pem + "\n" + pem)).toHaveLength(2);
  });
  it("rejects bad input", () => {
    expect(() => parseSaml({ idpEntityId: "x", ssoUrl: "http://idp/sso", certificate: pem })).toThrow(/https/);
    expect(() => parseCertificates("hello")).toThrow(/certificate/);
    expect(() => parseOidc({ issuer: "https://login.microsoftonline.com/t/v2.0/", clientId: "" })).toThrow(/client ID/);
  });
  it("trims the OIDC issuer", () => {
    expect(parseOidc({ issuer: "https://acme.okta.com/", clientId: "abc" }).issuer).toBe("https://acme.okta.com");
  });
});
