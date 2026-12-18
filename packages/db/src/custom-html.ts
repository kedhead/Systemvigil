/**
 * Business pages: custom header/footer HTML, extra head tags and custom
 * JavaScript. HTML is sanitized to markup only (no scripts, handlers or
 * frames) so it is safe on our own domain; JavaScript only ever runs on the
 * customer's own custom domain, a separate origin from the dashboard.
 */
import sanitizeHtml from "sanitize-html";

export const MAX_CUSTOM_HTML = 20_000;
export const MAX_CUSTOM_JS = 20_000;
export const MAX_HEAD_TAGS = 4_000;

const SAFE_STYLES = [
  "color", "background-color", "background", "text-align", "font-size", "font-weight", "font-style", "line-height",
  "margin", "margin-top", "margin-bottom", "margin-left", "margin-right", "padding", "padding-top", "padding-bottom",
  "padding-left", "padding-right", "border", "border-radius", "border-top", "border-bottom", "display", "gap",
  "justify-content", "align-items", "flex-wrap", "width", "max-width", "height", "max-height", "text-decoration",
];
// Values: no url(), expression() or anything that can fetch or run.
const SAFE_VALUE = /^(?!.*(url|expression|javascript|@import|\\))[#%.,\w\s()+-]{1,120}$/i;

const HTML_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    "a", "abbr", "b", "blockquote", "br", "code", "div", "em", "footer", "h1", "h2", "h3", "h4", "h5", "h6", "header",
    "hr", "i", "img", "li", "nav", "ol", "p", "pre", "section", "small", "span", "strong", "sub", "sup",
    "table", "tbody", "td", "tfoot", "th", "thead", "tr", "u", "ul",
  ],
  allowedAttributes: {
    "*": ["class", "style", "title", "aria-label", "role"],
    a: ["href", "target", "rel"],
    img: ["src", "alt", "width", "height", "loading"],
    td: ["colspan", "rowspan"],
    th: ["colspan", "rowspan"],
  },
  allowedSchemes: ["https", "mailto", "tel"],
  allowedSchemesByTag: { img: ["https"] },
  allowProtocolRelative: false,
  allowedStyles: { "*": Object.fromEntries(SAFE_STYLES.map((p) => [p, [SAFE_VALUE]])) },
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, ...(attribs.target === "_blank" ? { rel: "noopener noreferrer" } : {}) },
    }),
  },
  // Images only from absolute https URLs (relative ones would hit our own server).
  exclusiveFilter: (frame) => frame.tag === "img" && !/^https:\/\//i.test(frame.attribs.src ?? ""),
  disallowedTagsMode: "discard",
};

/** Markup only: strips scripts, event handlers, iframes, forms and unsafe URLs. */
export function sanitizeCustomHtml(html: string | null | undefined): string {
  if (!html) return "";
  return sanitizeHtml(html.slice(0, MAX_CUSTOM_HTML), HTML_OPTIONS).trim();
}

export interface HeadTag {
  tag: "meta" | "link";
  attrs: Record<string, string>;
}

const LINK_RELS = new Set(["icon", "shortcut icon", "apple-touch-icon", "preconnect", "dns-prefetch", "me", "author", "manifest"]);
const META_NAME = /^[\w:.-]{1,80}$/;

/**
 * Parse pasted <meta> and <link> tags (site verification, icons, Open Graph).
 * Anything else is dropped; returns the tags kept and the inputs that weren't.
 */
export function parseHeadTags(text: string | null | undefined): { tags: HeadTag[]; dropped: number } {
  const tags: HeadTag[] = [];
  let seen = 0;
  if (!text) return { tags, dropped: 0 };
  sanitizeHtml(text.slice(0, MAX_HEAD_TAGS), {
    allowedTags: ["meta", "link"],
    allowedAttributes: { meta: ["name", "property", "content", "http-equiv"], link: ["rel", "href", "sizes", "type"] },
    allowedSchemes: ["https"],
    allowProtocolRelative: false,
    exclusiveFilter: (frame) => {
      if (frame.tag !== "meta" && frame.tag !== "link") return false;
      seen++;
      const a = frame.attribs;
      if (frame.tag === "meta") {
        // http-equiv can redirect or set cookies/CSP: not allowed.
        const key = a.name ?? a.property;
        if (a["http-equiv"] || !key || !META_NAME.test(key) || a.content === undefined || a.content.length > 500) return true;
        if (/^(robots|viewport|referrer)$/i.test(key)) return true;
        tags.push({ tag: "meta", attrs: { ...(a.name ? { name: a.name } : { property: a.property! }), content: a.content } });
      } else {
        if (!a.rel || !LINK_RELS.has(a.rel.toLowerCase()) || !a.href?.startsWith("https://")) return true;
        tags.push({ tag: "link", attrs: { rel: a.rel, href: a.href, ...(a.sizes ? { sizes: a.sizes } : {}), ...(a.type ? { type: a.type } : {}) } });
      }
      return false;
    },
  });
  // Count every start tag the user wrote, to report ones we didn't keep.
  const written = (text.match(/<\s*[a-z]/gi) ?? []).length;
  return { tags, dropped: Math.max(0, written - tags.length, seen - tags.length) };
}

/** Light checks only: it's the customer's code, on their own domain. */
export function customJsProblem(js: string): string | null {
  if (js.length > MAX_CUSTOM_JS) return `Keep custom JavaScript under ${MAX_CUSTOM_JS / 1000} KB`;
  if (/<\/script/i.test(js)) return "Paste the JavaScript itself, without <script> tags";
  return null;
}
