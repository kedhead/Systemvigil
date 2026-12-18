"use client";
import { useActionState, useState } from "react";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { EMAIL_CONSENT_WORDING, SMS_CONSENT_WORDING } from "@systemvigil/core";
import { confirmSms, subscribe, subscribeSms, type SmsStep } from "../actions";

const input = "input dark:border-slate-700 dark:bg-slate-950";

/** Email or text alerts. Text is a two-step form: number, then the code we text. */
export function SubscribeChoice({ slug, pageName, canText, scope }: { slug: string; pageName: string; canText: boolean; scope: React.ReactNode }) {
  const [mode, setMode] = useState<"email" | "sms">("email");
  return (
    <>
      <h1 className="text-xl font-semibold">Get status updates</h1>
      <p className="mt-1 text-sm text-slate-500">
        We&apos;ll {mode === "sms" ? "text" : "email"} you when {pageName} has an incident or scheduled maintenance.
      </p>
      {canText && (
        <div role="tablist" className="sv-subscribe-tabs mt-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1 text-sm dark:bg-slate-800">
          {(["email", "sms"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-md py-1.5 font-medium ${mode === m ? "bg-white shadow-sm dark:bg-slate-950" : "text-slate-500"}`}
            >
              {m === "email" ? "Email" : "Text message"}
            </button>
          ))}
        </div>
      )}
      {mode === "email" ? (
        <ActionForm action={subscribe} className="mt-6 space-y-5" resetOnSuccess>
          <input type="hidden" name="slug" value={slug} />
          <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
          <div>
            <label className="label dark:text-slate-300" htmlFor="email">Email</label>
            <input id="email" name="email" type="email" required className={input} placeholder="you@company.com" />
          </div>
          {scope}
          {/* The consent record stores this exact sentence. */}
          <p className="text-xs text-slate-500">{EMAIL_CONSENT_WORDING(pageName)}</p>
          <SubmitButton className="btn w-full bg-brand text-white hover:opacity-90" pendingText="Subscribing…">Subscribe</SubmitButton>
        </ActionForm>
      ) : (
        <SmsForm slug={slug} pageName={pageName} scope={scope} />
      )}
    </>
  );
}

function SmsForm({ slug, pageName, scope }: { slug: string; pageName: string; scope: React.ReactNode }) {
  const [start, startAction] = useActionState<SmsStep, FormData>(subscribeSms, null);
  const [check, checkAction] = useActionState<SmsStep, FormData>(confirmSms, null);
  const [restart, setRestart] = useState(0);
  const pendingId = start?.pendingId && restart === 0 ? start.pendingId : null;

  if (check?.done) return <p className="mt-6 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{check.ok}</p>;

  if (pendingId) {
    return (
      <form action={checkAction} className="mt-6 space-y-4">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="pendingId" value={pendingId} />
        <p className="text-sm text-slate-600 dark:text-slate-300">We texted a 6-digit code to the number ending {start?.phone?.slice(-4)}. It works for 10 minutes.</p>
        <div>
          <label className="label dark:text-slate-300" htmlFor="code">Code</label>
          <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required className={`${input} tracking-[0.4em]`} placeholder="123456" />
        </div>
        {check?.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{check.error}</p>}
        <SubmitButton className="btn w-full bg-brand text-white hover:opacity-90" pendingText="Checking…">Confirm</SubmitButton>
        <button type="button" className="w-full text-center text-sm text-slate-500 underline" onClick={() => setRestart((n) => n + 1)}>Use a different number</button>
      </form>
    );
  }

  return (
    <form action={(fd) => { setRestart(0); return startAction(fd); }} className="mt-6 space-y-5">
      <input type="hidden" name="slug" value={slug} />
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      <div>
        <label className="label dark:text-slate-300" htmlFor="phone">Mobile number <span className="font-normal text-slate-400">(US or Canada)</span></label>
        <input id="phone" name="phone" type="tel" autoComplete="tel" required className={input} placeholder="(415) 555-0123" />
      </div>
      {scope}
      <label className="flex items-start gap-2 text-xs text-slate-500">
        <input type="checkbox" name="consent" required className="mt-0.5" style={{ accentColor: "var(--brand)" }} />
        <span>{SMS_CONSENT_WORDING(pageName)}</span>
      </label>
      {start?.error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{start.error}</p>}
      <SubmitButton className="btn w-full bg-brand text-white hover:opacity-90" pendingText="Sending code…">Text me a code</SubmitButton>
    </form>
  );
}
