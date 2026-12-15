import { z } from "zod";

/**
 * Rich text for incident and maintenance updates. The editor (Tiptap) saves
 * ProseMirror JSON; we never store or trust HTML from the browser. These
 * renderers only emit the node and mark types listed here, escape all text,
 * and only allow http(s)/mailto links and images that point at our own
 * attachments, so the output is safe to inject into pages and emails.
 */

export interface RichMark {
  type: string;
  attrs?: Record<string, unknown>;
}
export interface RichNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: RichNode[];
  marks?: RichMark[];
  text?: string;
}
export type RichDoc = RichNode & { type: "doc" };

export interface Attachment {
  id: string;
  name: string;
  size: number;
  contentType: string;
}

export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENTS_PER_UPDATE = 10;
export const ATTACHMENT_TYPES = [
  "image/png", "image/jpeg", "image/gif", "image/webp",
  "application/pdf", "text/plain", "text/csv",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation",
] as const;
export const isImageType = (t: string) => t.startsWith("image/");

const nodeSchema: z.ZodType<RichNode> = z.lazy(() =>
  z.object({
    type: z.string().max(40),
    attrs: z.record(z.string(), z.unknown()).optional(),
    content: z.array(nodeSchema).max(2000).optional(),
    marks: z.array(z.object({ type: z.string().max(40), attrs: z.record(z.string(), z.unknown()).optional() })).max(10).optional(),
    text: z.string().max(20000).optional(),
  }),
);

/** Parse the editor's hidden-input JSON. Returns null for empty input. */
export function parseRichDoc(raw: string | null | undefined): RichDoc | null {
  if (!raw) return null;
  if (raw.length > 200_000) throw new Error("That message is too long");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("Couldn't read the message. Try again.");
  }
  const doc = nodeSchema.parse(json);
  if (doc.type !== "doc") throw new Error("Couldn't read the message. Try again.");
  return doc as RichDoc;
}

/** Wrap plain text (old updates, the API, auto-created incidents) as a doc. */
export function textToRichDoc(text: string): RichDoc {
  return {
    type: "doc",
    content: text.split(/\n{2,}/).map((para) => ({
      type: "paragraph",
      content: para.split("\n").flatMap((line, i) => [...(i ? [{ type: "hardBreak" }] : []), ...(line ? [{ type: "text", text: line }] : [])]),
    })),
  };
}

export function isRichDocEmpty(doc: RichDoc | null | undefined): boolean {
  return !doc || (richToText(doc).trim() === "" && !JSON.stringify(doc).includes('"image"'));
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function safeHref(href: unknown): string | null {
  if (typeof href !== "string") return null;
  const h = href.trim();
  if (/^(https?:\/\/|mailto:)/i.test(h)) return h;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(h)) return `https://${h}`; // "example.com/path"
  return null;
}

export interface RenderOptions {
  mode: "web" | "email";
  /** Public URL for an attachment, used for inline images. */
  fileUrl: (fileId: string) => string;
  /** Brand colour for links in email. */
  linkColor?: string;
}

const EMAIL = {
  p: "margin:0 0 14px;line-height:1.55;color:#334155",
  h: "margin:18px 0 8px;font-size:16px;line-height:1.4;color:#0f172a",
  ul: "margin:0 0 14px;padding-left:22px;color:#334155;line-height:1.55",
  li: "margin:0 0 4px",
  quote: "margin:0 0 14px;padding:4px 0 4px 12px;border-left:3px solid #cbd5e1;color:#475569",
  pre: "margin:0 0 14px;padding:10px 12px;border-radius:8px;background:#f1f5f9;font:13px/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;color:#0f172a",
  code: "padding:1px 4px;border-radius:4px;background:#f1f5f9;font:13px ui-monospace,Menlo,Consolas,monospace",
  hr: "border:0;border-top:1px solid #e2e8f0;margin:18px 0",
  img: "display:block;max-width:100%;height:auto;border-radius:8px;margin:0 0 14px",
};

/** Preset text colours offered in the editor. Any hex colour is accepted when rendering. */
export const TEXT_COLORS = [
  { name: "Red", value: "#dc2626" },
  { name: "Orange", value: "#ea580c" },
  { name: "Amber", value: "#d97706" },
  { name: "Green", value: "#16a34a" },
  { name: "Teal", value: "#0d9488" },
  { name: "Blue", value: "#2563eb" },
  { name: "Indigo", value: "#4f46e5" },
  { name: "Purple", value: "#9333ea" },
  { name: "Pink", value: "#db2777" },
  { name: "Gray", value: "#64748b" },
] as const;

/**
 * Normalise a colour from the editor to "#rrggbb", or null if it isn't a
 * plain hex or rgb() colour. This is what keeps style attributes safe: only
 * this exact shape ever reaches the HTML.
 */
export function safeColor(c: unknown): string | null {
  if (typeof c !== "string") return null;
  const v = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{3})$/.exec(v);
  if (m) return `#${[...m[1]!].map((x) => x + x).join("")}`;
  m = /^#([0-9a-f]{6})$/.exec(v);
  if (m) return `#${m[1]}`;
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*[\d.]+\s*)?\)$/.exec(v);
  if (rgb) {
    const parts = rgb.slice(1, 4).map(Number);
    if (parts.some((n) => n > 255)) return null;
    return `#${parts.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  }
  return null;
}

function renderMarks(text: string, marks: RichMark[] | undefined, o: RenderOptions): string {
  let out = esc(text);
  for (const m of marks ?? []) {
    switch (m.type) {
      case "bold": out = `<strong>${out}</strong>`; break;
      case "italic": out = `<em>${out}</em>`; break;
      case "underline": out = `<u>${out}</u>`; break;
      case "strike": out = `<s>${out}</s>`; break;
      case "code": out = o.mode === "email" ? `<code style="${EMAIL.code}">${out}</code>` : `<code>${out}</code>`; break;
      case "link": {
        const href = safeHref(m.attrs?.href);
        if (href) {
          const style = o.mode === "email" ? ` style="color:${o.linkColor ?? "#4f46e5"};text-decoration:underline"` : "";
          out = `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow"${style}>${out}</a>`;
        }
        break;
      }
      case "textStyle": {
        // Inline style works on the page and in every email client.
        const color = safeColor(m.attrs?.color);
        if (color) out = `<span style="color:${color}">${out}</span>`;
        break;
      }
      // Unknown marks are dropped, keeping the text.
    }
  }
  return out;
}

function renderNodes(nodes: RichNode[] | undefined, o: RenderOptions): string {
  return (nodes ?? []).map((n) => renderNode(n, o)).join("");
}

function renderNode(n: RichNode, o: RenderOptions): string {
  const e = o.mode === "email";
  const inner = () => renderNodes(n.content, o);
  switch (n.type) {
    case "doc": return inner();
    case "text": return renderMarks(n.text ?? "", n.marks, o);
    case "hardBreak": return "<br>";
    case "paragraph": return e ? `<p style="${EMAIL.p}">${inner() || "&nbsp;"}</p>` : `<p>${inner()}</p>`;
    case "heading": {
      const level = Math.min(4, Math.max(2, Number(n.attrs?.level) || 3));
      return e ? `<p style="${EMAIL.h}"><strong>${inner()}</strong></p>` : `<h${level}>${inner()}</h${level}>`;
    }
    case "bulletList": return e ? `<ul style="${EMAIL.ul}">${inner()}</ul>` : `<ul>${inner()}</ul>`;
    case "orderedList": return e ? `<ol style="${EMAIL.ul}">${inner()}</ol>` : `<ol>${inner()}</ol>`;
    case "listItem": {
      // Tiptap wraps list item text in a paragraph; flatten it so email clients don't add gaps.
      const body = (n.content ?? []).map((c) => (c.type === "paragraph" ? renderNodes(c.content, o) : renderNode(c, o))).join("<br>");
      return e ? `<li style="${EMAIL.li}">${body}</li>` : `<li>${body}</li>`;
    }
    case "blockquote": return e ? `<div style="${EMAIL.quote}">${inner()}</div>` : `<blockquote>${inner()}</blockquote>`;
    case "codeBlock": {
      const text = esc((n.content ?? []).map((c) => c.text ?? "").join(""));
      return e ? `<pre style="${EMAIL.pre}">${text}</pre>` : `<pre><code>${text}</code></pre>`;
    }
    case "horizontalRule": return e ? `<hr style="${EMAIL.hr}">` : "<hr>";
    case "image": {
      const id = n.attrs?.fileId;
      if (typeof id !== "string" || !/^[\w-]{1,64}$/.test(id)) return "";
      const alt = typeof n.attrs?.alt === "string" ? n.attrs.alt : "";
      const src = esc(o.fileUrl(id));
      return e ? `<img src="${src}" alt="${esc(alt)}" width="520" style="${EMAIL.img}">` : `<img src="${src}" alt="${esc(alt)}" loading="lazy">`;
    }
    default:
      // Unknown block: keep any text inside it.
      return inner();
  }
}

export function richToHtml(doc: RichDoc, o: RenderOptions): string {
  return renderNode(doc, o);
}

/** Plain text for the text/plain email part, push, SMS and the API. */
export function richToText(doc: RichNode): string {
  const walk = (n: RichNode, listPrefix = ""): string => {
    switch (n.type) {
      case "text": {
        const href = n.marks?.find((m) => m.type === "link")?.attrs?.href;
        const safe = safeHref(href);
        return safe && safe !== n.text ? `${n.text ?? ""} (${safe})` : n.text ?? "";
      }
      case "hardBreak": return "\n";
      case "paragraph":
      case "heading":
      case "codeBlock": return (n.content ?? []).map((c) => walk(c)).join("") + "\n\n";
      case "blockquote": return (n.content ?? []).map((c) => walk(c)).join("").trimEnd().split("\n").map((l) => `> ${l}`).join("\n") + "\n\n";
      case "bulletList":
      case "orderedList":
        return (n.content ?? []).map((li, i) => walk(li, n.type === "orderedList" ? `${i + 1}. ` : "• ")).join("") + "\n";
      case "listItem": return listPrefix + (n.content ?? []).map((c) => walk(c)).join("").trim() + "\n";
      case "horizontalRule": return "---\n\n";
      case "image": return "";
      default: return (n.content ?? []).map((c) => walk(c)).join("");
    }
  };
  return walk(doc).replace(/\n{3,}/g, "\n\n").trim();
}

/** File ids of images embedded in a doc. */
export function inlineImageIds(doc: RichNode | null | undefined): string[] {
  const out: string[] = [];
  const walk = (n: RichNode) => {
    if (n.type === "image" && typeof n.attrs?.fileId === "string") out.push(n.attrs.fileId);
    n.content?.forEach(walk);
  };
  if (doc) walk(doc);
  return out;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
