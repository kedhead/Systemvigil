"use client";
import { useState, useTransition } from "react";
import { STATUS_LABELS, VENDOR_PRESETS } from "@systemvigil/core";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { StatusDot } from "@/components/status";
import { addExternalSource, lookUpVendor, type PreviewResult } from "./actions";

export function AddServiceForm({ components }: { components: { id: string; name: string }[] }) {
  const [url, setUrl] = useState("");
  const [result, setResult] = useState<PreviewResult>(null);
  const [pending, start] = useTransition();
  const preview = result?.preview;

  const lookUp = (u = url) => {
    if (!u.trim()) return;
    start(async () => setResult(await lookUpVendor(u)));
  };

  return (
    <div className="space-y-3">
      <div>
        <label className="label" htmlFor="vendor-preset">Popular services</label>
        <select
          id="vendor-preset"
          className="input"
          value=""
          onChange={(e) => {
            if (!e.target.value) return;
            setUrl(e.target.value);
            lookUp(e.target.value);
          }}
        >
          <option value="">Pick one, or type an address below</option>
          {VENDOR_PRESETS.map((p) => <option key={p.url} value={p.url}>{p.name}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="vendor-url">Status page address</label>
        <div className="flex gap-2">
          <input
            id="vendor-url"
            className="input"
            placeholder="status.vendor.com"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setResult(null); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); lookUp(); } }}
          />
          <button type="button" className="btn-secondary shrink-0" onClick={() => lookUp()} disabled={pending || !url.trim()}>
            {pending ? "Reading…" : "Look up"}
          </button>
        </div>
        <p className="mt-1 text-xs text-slate-500">Works with status pages built on Atlassian Statuspage, which most SaaS vendors use.</p>
      </div>
      {result?.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{result.error}</p>}
      {preview && (
        <ActionForm action={addExternalSource} className="space-y-3 border-t border-slate-100 pt-3">
          <input type="hidden" name="url" value={preview.pageUrl} />
          <p className="flex items-center gap-2 text-sm">
            <StatusDot status={preview.overall} />
            <span><span className="font-medium">{preview.name}</span> <span className="text-slate-500">· {STATUS_LABELS[preview.overall]} right now</span></span>
          </p>
          <div>
            <label className="label" htmlFor="vendor-component">Follow</label>
            <select id="vendor-component" name="vendorComponentId" className="input" defaultValue="">
              <option value="">Their whole page (overall status)</option>
              {preview.components.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.groupName ? `${c.groupName} › ` : ""}{c.name}{c.isGroup ? " (group)" : ""}{c.status && c.status !== "operational" ? ` · ${STATUS_LABELS[c.status]}` : ""}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="own-component">Show it on your component</label>
            <select id="own-component" name="componentId" className="input" required>
              {components.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <label className="flex items-start gap-2 text-sm text-slate-700">
            <input type="checkbox" name="autoIncident" defaultChecked className="mt-1 accent-indigo-600" />
            <span>Open an incident and notify subscribers when they have an outage <span className="text-slate-500">(off: only the component status changes)</span></span>
          </label>
          <SubmitButton className="btn-primary w-full" pendingText="Adding…">Start following</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
