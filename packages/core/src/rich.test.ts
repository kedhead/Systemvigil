import { describe, expect, it } from "vitest";
import { inlineImageIds, isRichDocEmpty, parseRichDoc, richToHtml, richToText, textToRichDoc, type RichDoc } from "./rich";

const o = { mode: "web" as const, fileUrl: (id: string) => `https://app/f/${id}` };
const doc: RichDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Impact" }] },
    { type: "paragraph", content: [{ type: "text", text: "API is " }, { type: "text", text: "down", marks: [{ type: "bold" }] }, { type: "text", text: ". See " }, { type: "text", text: "docs", marks: [{ type: "link", attrs: { href: "https://x.io/d" } }] }] },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "EU" }] }] }, { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "US" }] }] }] },
    { type: "image", attrs: { fileId: "abc123", alt: "graph" } },
  ],
};

describe("richToHtml", () => {
  it("renders the allowed formatting", () => {
    const html = richToHtml(doc, o);
    expect(html).toContain("<h3>Impact</h3>");
    expect(html).toContain("<strong>down</strong>");
    expect(html).toContain('<a href="https://x.io/d" target="_blank" rel="noopener noreferrer nofollow">docs</a>');
    expect(html).toContain("<ul><li>EU</li><li>US</li></ul>");
    expect(html).toContain('<img src="https://app/f/abc123" alt="graph" loading="lazy">');
  });

  it("inlines styles for email", () => {
    const html = richToHtml(doc, { ...o, mode: "email", linkColor: "#ff0000" });
    expect(html).toMatch(/<p style="[^"]+">API is <strong>down<\/strong>/);
    expect(html).toContain("color:#ff0000");
    expect(html).not.toContain("<h3>");
  });

  it("neutralises hostile input", () => {
    const evil: RichDoc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "<script>alert(1)</script>" }] },
        { type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
        { type: "paragraph", content: [{ type: "text", text: "y", marks: [{ type: "link", attrs: { href: 'https://a.io/"onmouseover="alert(1)' } }] }] },
        { type: "image", attrs: { src: "https://evil/x.png", fileId: "../../etc" } },
        { type: "iframe", attrs: { src: "https://evil" }, content: [{ type: "text", text: "kept" }] },
        { type: "paragraph", content: [{ type: "text", text: "z", marks: [{ type: "onclick" }] }] },
      ],
    };
    const html = richToHtml(evil, o);
    expect(html).not.toMatch(/<script|javascript:|<iframe|evil|onclick|"onmouseover/);
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("<p>x</p>");
    expect(html).toContain("&quot;onmouseover=&quot;");
    expect(html).toContain("kept");
  });
});

describe("text and helpers", () => {
  it("makes readable plain text", () => {
    expect(richToText(doc)).toBe("Impact\n\nAPI is down. See docs (https://x.io/d)\n\n• EU\n• US");
  });
  it("round-trips plain text", () => {
    expect(richToText(textToRichDoc("Line one\nline two\n\nNext para"))).toBe("Line one\nline two\n\nNext para");
  });
  it("parses and validates editor JSON", () => {
    expect(parseRichDoc("")).toBeNull();
    expect(parseRichDoc(JSON.stringify(doc))?.content?.length).toBe(4);
    expect(() => parseRichDoc("{oops")).toThrow();
    expect(() => parseRichDoc('{"type":"paragraph"}')).toThrow();
  });
  it("detects empty docs and finds images", () => {
    expect(isRichDocEmpty({ type: "doc", content: [{ type: "paragraph" }] })).toBe(true);
    expect(isRichDocEmpty({ type: "doc", content: [{ type: "image", attrs: { fileId: "a" } }] })).toBe(false);
    expect(inlineImageIds(doc)).toEqual(["abc123"]);
  });
});
