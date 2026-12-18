import { describe, expect, it } from "vitest";
import { customJsProblem, parseHeadTags, sanitizeCustomHtml } from "./custom-html";

describe("sanitizeCustomHtml", () => {
  it("keeps markup and safe links", () => {
    const out = sanitizeCustomHtml('<div class="x"><a href="https://acme.com" target="_blank">Acme</a> <strong>hi</strong></div>');
    expect(out).toContain('<a href="https://acme.com" target="_blank" rel="noopener noreferrer">Acme</a>');
    expect(out).toContain("<strong>hi</strong>");
  });
  it("strips scripts, handlers, frames, forms and unsafe urls", () => {
    const out = sanitizeCustomHtml('<script>alert(1)</script><img src="x" onerror="alert(1)"><iframe src="https://evil"></iframe><form action="/x"><input></form><a href="javascript:alert(1)">x</a><svg onload=alert(1)></svg><img src="http://plain/x.png">');
    expect(out).not.toMatch(/script|onerror|iframe|form|input|javascript|svg|onload|http:\/\/|<img/i);
    expect(sanitizeCustomHtml('<img src="https://acme.com/logo.png" alt="Acme">')).toContain('src="https://acme.com/logo.png"');
  });
  it("filters styles", () => {
    const out = sanitizeCustomHtml('<p style="color: red; background: url(https://x/y.png); position: fixed">t</p>');
    expect(out).toContain("color:red");
    expect(out).not.toMatch(/url|position/);
  });
});

describe("parseHeadTags", () => {
  it("keeps verification meta and icon links", () => {
    const { tags, dropped } = parseHeadTags('<meta name="google-site-verification" content="abc"><meta property="og:image" content="https://x/i.png"><link rel="icon" href="https://acme.com/f.ico">');
    expect(tags).toHaveLength(3);
    expect(dropped).toBe(0);
  });
  it("drops scripts, http-equiv, robots and stylesheet links", () => {
    const { tags, dropped } = parseHeadTags('<script src="https://x"></script><meta http-equiv="refresh" content="0;url=https://evil"><meta name="robots" content="index"><link rel="stylesheet" href="https://x/a.css"><link rel="icon" href="http://x/f.ico">');
    expect(tags).toHaveLength(0);
    expect(dropped).toBeGreaterThanOrEqual(5);
  });
});

describe("customJsProblem", () => {
  it("flags script tags and size", () => {
    expect(customJsProblem("console.log(1)")).toBeNull();
    expect(customJsProblem("</script><b>")).toMatch(/without/);
    expect(customJsProblem("x".repeat(30_000))).toMatch(/KB/);
  });
});
