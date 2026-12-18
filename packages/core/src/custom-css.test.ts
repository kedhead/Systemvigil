import { describe, expect, it } from "vitest";
import { cssProblem } from "./custom-css";

describe("cssProblem", () => {
  it("allows ordinary CSS and https images", () => {
    expect(cssProblem(".sv-header { background: url('https://cdn.acme.com/bg.png') } .sv-footer a { color: #333 }")).toBeNull();
    expect(cssProblem("@media (max-width: 600px) { .sv-main { padding: 0 } }")).toBeNull();
  });
  it("blocks escapes from the style tag and script features", () => {
    expect(cssProblem("</style><script>alert(1)</script>")).toMatch(/</);
    expect(cssProblem("@import url(https://x.com/a.css);")).toMatch(/@import/);
    expect(cssProblem("@\\69mport 'x';")).toMatch(/@import/);
    expect(cssProblem("a { width: expression(alert(1)) }")).toMatch(/script/);
    expect(cssProblem("a { background: url(javascript:alert(1)) }")).toMatch(/script/);
    expect(cssProblem("a { background: url(http://insecure.com/x.png) }")).toMatch(/https/);
  });
  it("checks braces and size", () => {
    expect(cssProblem("a { color: red")).toMatch(/never closed/);
    expect(cssProblem("a } {")).toMatch(/no matching/);
    expect(cssProblem("a{}".repeat(8000))).toMatch(/under/);
  });
});
