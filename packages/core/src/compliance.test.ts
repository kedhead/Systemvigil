import { describe, expect, it } from "vitest";
import { clientIp, csvCell, erasureTarget, normalizeMailingAddress, toCsv } from "./compliance";

describe("csv", () => {
  it("quotes and neutralizes formulas", () => {
    expect(csvCell('a "b"')).toBe('"a ""b"""');
    expect(csvCell("=HYPERLINK(1)")).toBe(`"'=HYPERLINK(1)"`);
    expect(csvCell("+14155550123")).toBe(`"'+14155550123"`);
    expect(csvCell(null)).toBe('""');
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe('"a","b"\r\n"1","x"\r\n');
  });
});

describe("erasureTarget", () => {
  it("normalizes emails and phones", () => {
    expect(erasureTarget(" Ann@Acme.com ")).toEqual({ channel: "email", target: "ann@acme.com" });
    expect(erasureTarget("(415) 555-0123")).toEqual({ channel: "sms", target: "+14155550123" });
    expect(erasureTarget("+1 415 555 0123")).toEqual({ channel: "sms", target: "+14155550123" });
    expect(() => erasureTarget("bob")).toThrow();
  });
});

describe("misc", () => {
  it("takes the first forwarded IP", () => {
    expect(clientIp("203.0.113.5, 10.0.0.1")).toBe("203.0.113.5");
    expect(clientIp("", "::1")).toBe("::1");
    expect(clientIp("<script>")).toBeNull();
  });
  it("flattens a mailing address", () => {
    expect(normalizeMailingAddress("Acme Inc\n 1 Main St \n\nSpringfield, IL 62701")).toBe("Acme Inc, 1 Main St, Springfield, IL 62701");
    expect(() => normalizeMailingAddress("<b>x</b>")).toThrow();
  });
});
