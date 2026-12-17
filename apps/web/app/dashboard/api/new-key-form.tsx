"use client";
import { useActionState, useEffect, useRef } from "react";
import { SubmitButton } from "@/components/action-form";
import { CopyField } from "@/components/copy-field";
import { newApiKey, type NewKeyResult } from "./actions";

export function NewKeyForm() {
  const [state, action] = useActionState<NewKeyResult, FormData>(newApiKey, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.key) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="space-y-4">
      <div>
        <label className="label">Name</label>
        <input name="name" className="input" placeholder="e.g. Datadog, deploy script, Zapier" required />
      </div>
      <div>
        <span className="label">Access</span>
        <div className="space-y-1 text-sm text-slate-700">
          <label className="flex items-start gap-2">
            <input type="radio" name="scope" value="read" defaultChecked className="mt-1 accent-indigo-600" />
            <span>Read only <span className="text-slate-500">— status, components, incidents and maintenance.</span></span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="scope" value="write" className="mt-1 accent-indigo-600" />
            <span>Read and write <span className="text-slate-500">— can also post incidents, updates and maintenance, and change component status. These notify subscribers like the dashboard does.</span></span>
          </label>
        </div>
      </div>
      <SubmitButton pendingText="Creating…">Create key</SubmitButton>
      {state?.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{state.error}</p>}
      {state?.key && (
        <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-sm font-medium text-emerald-800">{state.ok}. Copy it now: this is the only time we show it.</p>
          <CopyField value={state.key} label="New API key" />
        </div>
      )}
    </form>
  );
}
