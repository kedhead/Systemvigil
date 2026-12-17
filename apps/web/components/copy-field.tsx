"use client";
import { useState } from "react";

/** Read-only snippet with a Copy button. */
export function CopyField({ value, label, multiline }: { value: string; label: string; multiline?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="flex items-start gap-2">
      {multiline ? (
        <textarea readOnly value={value} aria-label={label} rows={3} className="input min-h-0 flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
      ) : (
        <input readOnly value={value} aria-label={label} className="input flex-1 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
      )}
      <button type="button" onClick={copy} className="btn-secondary shrink-0 px-3 py-2 text-xs">{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}
