"use client";
import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import { ATTACHMENT_MAX_BYTES, TEXT_COLORS, ATTACHMENT_TYPES, ATTACHMENTS_PER_UPDATE, formatBytes, isImageType, type Attachment, type RichDoc } from "@systemvigil/core";

/** Images carry the attachment id; the renderer builds the URL from it. */
const AttachmentImage = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), fileId: { default: null } };
  },
});

function Btn({ on, active, label, children, disabled }: { on: () => void; active?: boolean; label: string; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={on}
      className={`flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-sm transition ${active ? "bg-indigo-100 text-indigo-700" : "text-slate-600 hover:bg-slate-100"} disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor, onImage, onFile, uploading, allowFiles }: { editor: Editor; onImage: () => void; onFile: () => void; uploading: boolean; allowFiles: boolean }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"), italic: e.isActive("italic"), underline: e.isActive("underline"), strike: e.isActive("strike"),
      h: e.isActive("heading", { level: 3 }), ul: e.isActive("bulletList"), ol: e.isActive("orderedList"), quote: e.isActive("blockquote"),
      code: e.isActive("code"), link: e.isActive("link"), href: (e.getAttributes("link").href as string | undefined) ?? "",
      color: (e.getAttributes("textStyle").color as string | undefined) ?? "",
    }),
  });
  const [linking, setLinking] = useState(false);
  const [coloring, setColoring] = useState(false);
  const [href, setHref] = useState("");
  const c = () => editor.chain().focus();
  const applyLink = () => {
    const v = href.trim();
    if (!v) c().extendMarkRange("link").unsetLink().run();
    else c().extendMarkRange("link").setLink({ href: /^(https?:|mailto:)/i.test(v) ? v : `https://${v}` }).run();
    setLinking(false);
  };
  return (
    <div className="border-b border-slate-200 bg-slate-50/70">
      <div className="flex flex-wrap items-center gap-0.5 px-1.5 py-1">
        <Btn label="Bold (Ctrl+B)" active={s.bold} on={() => c().toggleBold().run()}><b>B</b></Btn>
        <Btn label="Italic (Ctrl+I)" active={s.italic} on={() => c().toggleItalic().run()}><i>I</i></Btn>
        <Btn label="Underline (Ctrl+U)" active={s.underline} on={() => c().toggleUnderline().run()}><u>U</u></Btn>
        <Btn label="Strikethrough" active={s.strike} on={() => c().toggleStrike().run()}><s>S</s></Btn>
        <Btn label="Text color" active={coloring} on={() => { setColoring((x) => !x); setLinking(false); }}>
          <span className="flex flex-col items-center leading-none">
            <span className="font-semibold">A</span>
            <span className="mt-0.5 h-1 w-4 rounded-sm" style={{ background: s.color || "#334155" }} />
          </span>
        </Btn>
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <Btn label="Heading" active={s.h} on={() => c().toggleHeading({ level: 3 }).run()}><span className="font-semibold">H</span></Btn>
        <Btn label="Bulleted list" active={s.ul} on={() => c().toggleBulletList().run()}>•≡</Btn>
        <Btn label="Numbered list" active={s.ol} on={() => c().toggleOrderedList().run()}>1≡</Btn>
        <Btn label="Quote" active={s.quote} on={() => c().toggleBlockquote().run()}>❝</Btn>
        <Btn label="Code" active={s.code} on={() => c().toggleCode().run()}><span className="font-mono text-xs">{"</>"}</span></Btn>
        <Btn label="Link" active={s.link} on={() => { setHref(s.href); setLinking((x) => !x); setColoring(false); }}>🔗</Btn>
        {allowFiles && (
          <>
            <span className="mx-1 h-5 w-px bg-slate-200" />
            <Btn label="Insert image" on={onImage} disabled={uploading}>🖼</Btn>
            <Btn label="Attach file" on={onFile} disabled={uploading}>📎</Btn>
          </>
        )}
        {uploading && <span className="ml-1 text-xs text-slate-500">Uploading…</span>}
      </div>
      {coloring && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200 px-2 py-1.5">
          <button
            type="button"
            title="Default"
            aria-label="Default color"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => { c().unsetColor().removeEmptyTextStyle().run(); setColoring(false); }}
            className={`flex h-6 items-center rounded-md border px-2 text-xs ${!s.color ? "border-indigo-500 text-indigo-700" : "border-slate-200 text-slate-600 hover:border-slate-300"}`}
          >
            Default
          </button>
          {TEXT_COLORS.map((col) => (
            <button
              key={col.value}
              type="button"
              title={col.name}
              aria-label={col.name}
              aria-pressed={s.color.toLowerCase() === col.value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { c().setColor(col.value).run(); setColoring(false); }}
              className={`h-6 w-6 rounded-full ring-offset-1 transition hover:scale-110 ${s.color.toLowerCase() === col.value ? "ring-2 ring-slate-700" : ""}`}
              style={{ background: col.value }}
            />
          ))}
          <label title="Custom color" className="relative ml-1 flex h-6 cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 text-xs text-slate-600 hover:border-slate-300">
            <span className="h-3 w-3 rounded-full" style={{ background: "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)" }} />
            Custom
            <input
              type="color"
              className="absolute inset-0 cursor-pointer opacity-0"
              value={/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#334155"}
              onChange={(e) => editor.chain().setColor(e.target.value).run()}
            />
          </label>
        </div>
      )}
      {linking && (
        <div className="flex items-center gap-2 border-t border-slate-200 px-2 py-1.5">
          <input
            autoFocus
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); applyLink(); }
              if (e.key === "Escape") setLinking(false);
            }}
            placeholder="https://… (empty removes the link)"
            className="input !py-1 text-sm"
          />
          <button type="button" className="btn-secondary !py-1 !text-xs" onClick={applyLink}>Apply</button>
        </div>
      )}
    </div>
  );
}

/**
 * Rich text field for incident and maintenance posts. Submits the editor JSON
 * in a hidden input called `name`, and the uploaded file ids as
 * `attachmentIds`. Files upload as soon as they're picked.
 */
export function RichEditor({
  name,
  slug,
  initial,
  placeholder = "Write an update…",
  minHeight = "min-h-28",
  allowFiles = true,
}: {
  name: string;
  slug: string;
  initial?: RichDoc | null;
  placeholder?: string;
  minHeight?: string;
  /** Off for templates: files belong to one post. */
  allowFiles?: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [json, setJson] = useState(initial ? JSON.stringify(initial) : "");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: { levels: [3] }, link: { openOnClick: false, autolink: true, defaultProtocol: "https" } }),
      AttachmentImage.configure({ inline: false }),
      Placeholder.configure({ placeholder }),
      TextStyle,
      Color,
    ],
    content: initial ?? "",
    editorProps: { attributes: { class: `tiptap px-3 py-2.5 text-sm ${minHeight}` } },
    onUpdate: ({ editor: e }) => setJson(e.isEmpty ? "" : JSON.stringify(e.getJSON())),
  });

  // Clear after a successful post (ActionForm resets the form).
  useEffect(() => {
    const form = wrap.current?.closest("form");
    if (!form || !editor) return;
    const onReset = () => {
      editor.commands.clearContent();
      setJson("");
      setFiles([]);
      setError(null);
    };
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [editor]);

  async function upload(list: FileList | null, asImage: boolean) {
    if (!list?.length || !editor) return;
    setError(null);
    const picked = [...list];
    if (files.length + picked.length > ATTACHMENTS_PER_UPDATE) return setError(`Up to ${ATTACHMENTS_PER_UPDATE} files per update.`);
    for (const f of picked) {
      if (f.size > ATTACHMENT_MAX_BYTES) return setError(`${f.name} is over ${formatBytes(ATTACHMENT_MAX_BYTES)}.`);
      if (!(ATTACHMENT_TYPES as readonly string[]).includes(f.type)) return setError(`${f.name}: that file type isn't supported.`);
    }
    setUploading(true);
    try {
      for (const f of picked) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch("/api/attachments", { method: "POST", body: fd });
        const data = (await res.json().catch(() => ({}))) as Attachment & { error?: string };
        if (!res.ok) throw new Error(data.error || "Upload failed");
        setFiles((x) => [...x, data]);
        if (asImage && isImageType(data.contentType)) {
          editor.chain().focus().insertContent({ type: "image", attrs: { src: `/s/${slug}/files/${data.id}`, alt: data.name, fileId: data.id } }).run();
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  const inlineIds = new Set<string>();
  editor?.state.doc.descendants((n) => {
    if (n.type.name === "image" && n.attrs.fileId) inlineIds.add(n.attrs.fileId as string);
  });

  return (
    <div ref={wrap}>
      <div className="overflow-hidden rounded-lg border border-slate-300 bg-white focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
        {editor && <Toolbar editor={editor} uploading={uploading} allowFiles={allowFiles} onImage={() => imageInput.current?.click()} onFile={() => fileInput.current?.click()} />}
        <EditorContent editor={editor} />
      </div>
      <input type="hidden" name={name} value={json} />
      {files.map((f) => <input key={f.id} type="hidden" name="attachmentIds" value={f.id} />)}
      <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange={(e) => { void upload(e.target.files, true); e.target.value = ""; }} />
      <input ref={fileInput} type="file" accept={ATTACHMENT_TYPES.join(",")} multiple hidden onChange={(e) => { void upload(e.target.files, false); e.target.value = ""; }} />
      {files.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2">
          {files.map((f) => (
            <li key={f.id} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs">
              <span aria-hidden>{isImageType(f.contentType) ? "🖼" : "📎"}</span>
              <span className="max-w-48 truncate font-medium">{f.name}</span>
              <span className="text-slate-400">{formatBytes(f.size)}{inlineIds.has(f.id) ? " · inline" : ""}</span>
              <button type="button" aria-label={`Remove ${f.name}`} className="ml-1 text-slate-400 hover:text-rose-600" onClick={() => {
                setFiles((x) => x.filter((y) => y.id !== f.id));
                if (editor && inlineIds.has(f.id)) {
                  const { tr } = editor.state;
                  editor.state.doc.descendants((n, pos) => {
                    if (n.type.name === "image" && n.attrs.fileId === f.id) tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + n.nodeSize));
                  });
                  editor.view.dispatch(tr);
                }
              }}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
      {allowFiles && <p className="mt-1 text-xs text-slate-400">Formatting, colors and images show on the status page and in emails. Files are sent as download links.</p>}
    </div>
  );
}
