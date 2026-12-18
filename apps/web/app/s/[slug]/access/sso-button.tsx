"use client";
import { useState } from "react";
import { ssoSignIn, type SsoTargetLite } from "@/lib/sso-client";
import { clientAuth } from "@/lib/firebase-client";
import { ssoAccess } from "../actions";

/** Private page: sign in with the company's SSO instead of an emailed link. */
export function SsoViewerButton({ slug, target }: { slug: string; target: SsoTargetLite }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-5">
      <button
        type="button"
        disabled={busy}
        className="btn w-full border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const cred = await ssoSignIn(target);
            const idToken = await cred.user.getIdToken();
            await clientAuth().signOut().catch(() => {});
            clientAuth().tenantId = null;
            const r = await ssoAccess(slug, idToken);
            if (r?.error) throw new Error(r.error);
          } catch (e) {
            const code = (e as { code?: string })?.code ?? "";
            if (String((e as { digest?: string })?.digest ?? "").startsWith("NEXT_REDIRECT")) throw e;
            setError(code.includes("popup-closed") || code.includes("cancelled-popup") ? "Sign-in was cancelled." : e instanceof Error ? e.message : "Something went wrong.");
            setBusy(false);
          }
        }}
      >
        {busy ? "Signing in…" : "Sign in with company SSO"}
      </button>
      {error && <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
    </div>
  );
}
