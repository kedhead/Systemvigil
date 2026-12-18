import { ActionForm, SubmitButton } from "@/components/action-form";
import { loadPublic } from "@/lib/public";
import { headers } from "next/headers";
import { privateGate } from "@systemvigil/db";
import { requestAccess } from "../actions";
import { SsoViewerButton } from "./sso-button";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/** Shown instead of a private page to anyone the proxy didn't let in. */
export default async function AccessPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { summary } = await loadPublic(slug);
  const gate = await privateGate(slug.toLowerCase());
  // Company SSO works on our own address only (custom domains aren't authorized Firebase sign-in domains).
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0]!.trim().split(":")[0];
  const ours = (() => { try { return new URL(process.env.APP_URL ?? "").hostname; } catch { return ""; } })();
  const ssoHere = !!gate?.sso && (host === ours || host === "localhost" || host === "127.0.0.1");
  return (
    <div className="sv-access mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-lg dark:bg-slate-800" aria-hidden>🔒</div>
      <h1 className="text-xl font-semibold">This status page is private</h1>
      <p className="mt-1 text-sm text-slate-500">Enter your work email. If {summary.page.name} gave you access, we&apos;ll email you a sign-in link.</p>
      <ActionForm action={requestAccess} className="mt-6 space-y-4" resetOnSuccess>
        <input type="hidden" name="slug" value={slug} />
        <div>
          <label className="label dark:text-slate-300" htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="email" required className="input dark:border-slate-700 dark:bg-slate-950" placeholder="you@company.com" />
        </div>
        <SubmitButton className="btn w-full bg-brand text-white hover:opacity-90" pendingText="Sending…">Email me a sign-in link</SubmitButton>
      </ActionForm>
      {ssoHere && gate?.sso && <SsoViewerButton slug={slug} target={gate.sso} />}
    </div>
  );
}
