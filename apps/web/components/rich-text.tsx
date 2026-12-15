import { formatBytes, isImageType, richToHtml, type Attachment, type RichDoc } from "@systemvigil/core";

/**
 * Show an update's message: the rich body when there is one (rendered by our
 * allowlist renderer, so it's safe to inject), otherwise the plain text.
 */
export function RichText({ body, message, slug, className = "" }: { body?: RichDoc | null; message: string; slug: string; className?: string }) {
  if (!body) return <p className={`whitespace-pre-line ${className}`}>{message}</p>;
  const html = richToHtml(body, { mode: "web", fileUrl: (id) => `/s/${slug}/files/${id}` });
  return <div className={`rich ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Non-image files, plus images that weren't placed inline. */
export function AttachmentList({ attachments, body, slug }: { attachments?: Attachment[]; body?: RichDoc | null; slug: string }) {
  const inline = new Set<string>();
  JSON.stringify(body ?? {}, (k, v) => (k === "fileId" && typeof v === "string" ? (inline.add(v), v) : v));
  const files = (attachments ?? []).filter((a) => !(isImageType(a.contentType) && inline.has(a.id)));
  if (!files.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {files.map((a) => (
        <li key={a.id}>
          <a href={`/s/${slug}/files/${a.id}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1 text-xs hover:border-indigo-300 hover:bg-indigo-50 dark:border-slate-700 dark:hover:bg-slate-800">
            <span aria-hidden>📎</span>
            <span className="max-w-48 truncate font-medium">{a.name}</span>
            <span className="text-slate-400">{formatBytes(a.size)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
