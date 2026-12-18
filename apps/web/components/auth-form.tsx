"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  type UserCredential,
} from "firebase/auth";
import { clientAuth } from "@/lib/firebase-client";
import { SSO_TENANT_KEY, ssoSignIn } from "@/lib/sso-client";
import { findSso } from "@/app/login/actions";
import { Logo } from "./status";

function friendly(e: unknown) {
  const code = (e as { code?: string })?.code ?? "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) return "Email or password is incorrect.";
  if (code.includes("email-already-in-use")) return "That email already has an account. Try signing in.";
  if (code.includes("weak-password")) return "Use at least 6 characters for your password.";
  if (code.includes("popup-closed") || code.includes("cancelled-popup")) return "Sign-in was cancelled.";
  return e instanceof Error ? e.message : "Something went wrong.";
}

const NEXT_KEY = "sv-next";

/** Only same-site paths, so the link can't bounce people to another site. */
function safeNext(v: string | null | undefined): string | null {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : null;
}

export function AuthForm({ mode, next, ssoRequired }: { mode: "login" | "signup"; next?: string; ssoRequired?: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sso, setSso] = useState(!!ssoRequired);
  const [ssoTarget, setSsoTarget] = useState<Awaited<ReturnType<typeof findSso>> | null>(null);

  async function finish(cred: UserCredential) {
    const idToken = await cred.user.getIdToken();
    const res = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken }) });
    if (!res.ok) {
      const msg = ((await res.json().catch(() => ({}))) as { error?: string }).error;
      await clientAuth().signOut().catch(() => {});
      clientAuth().tenantId = null;
      throw new Error(res.status === 403 && msg ? msg : "Could not start your session.");
    }
    // Google may have sent us away and back (redirect sign-in), so the target is also kept in sessionStorage.
    const target = safeNext(next) ?? safeNext(sessionStorage.getItem(NEXT_KEY)) ?? "/dashboard";
    sessionStorage.removeItem(NEXT_KEY);
    router.push(target);
    router.refresh();
  }

  // Start Firebase Auth as soon as the page loads. On iPhone Safari the popup
  // must open right after the tap; if Auth (and its hidden iframe) only spins up
  // on the tap, the popup opens too late and Safari blocks it.
  // This also finishes a redirect sign-in when we come back from Google.
  useEffect(() => {
    if (safeNext(next)) sessionStorage.setItem(NEXT_KEY, next!);
    const a = clientAuth();
    // Coming back from a company SSO redirect: finish inside that org's tenant.
    const tenant = sessionStorage.getItem(SSO_TENANT_KEY);
    if (tenant) {
      a.tenantId = tenant;
      sessionStorage.removeItem(SSO_TENANT_KEY);
    }
    getRedirectResult(a)
      .then((cred) => {
        if (!cred) return;
        setBusy(true);
        return finish(cred);
      })
      .catch((e) => {
        setError(friendly(e));
        setBusy(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function google() {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    void run(async () => {
      try {
        return await signInWithPopup(auth(), provider);
      } catch (e) {
        const code = (e as { code?: string })?.code ?? "";
        // Popup still blocked (strict blockers, in-app browsers): go the redirect
        // way instead. The page navigates to Google and back, then the effect
        // above completes the sign-in.
        if (code.includes("popup-blocked") || code.includes("operation-not-supported")) {
          await signInWithRedirect(auth(), provider);
        }
        throw e;
      }
    });
  }

  // Two steps: look up the org's SSO, then a second click opens the provider.
  // The popup has to open straight from a click, or browsers block it.
  async function lookUpSso() {
    setBusy(true);
    setError("");
    const t = await findSso(email).catch(() => ({ error: "Something went wrong." }));
    setBusy(false);
    if ("error" in t) setError(t.error);
    else setSsoTarget(t);
  }
  function companySso() {
    if (!ssoTarget || "error" in ssoTarget) return;
    void run(() => ssoSignIn(ssoTarget, email));
  }

  async function run(fn: () => Promise<UserCredential>) {
    setBusy(true);
    setError("");
    try {
      await finish(await fn());
    } catch (e) {
      setError(friendly(e));
      setBusy(false);
    }
  }

  const auth = () => clientAuth();
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-indigo-50 to-slate-50 px-4">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-8 flex justify-center text-lg"><Logo /></Link>
        <div className="card p-7">
          <h1 className="text-xl font-semibold">{mode === "login" ? "Welcome back" : "Create your account"}</h1>
          <p className="mt-1 text-sm text-slate-500">{mode === "login" ? "Sign in to manage your status page." : "Your status page is a couple of minutes away."}</p>
          {ssoRequired && <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Your organization now requires single sign-on. Sign in with SSO to continue.</p>}
          {sso ? (
            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (ssoTarget && !("error" in ssoTarget)) companySso();
                else void lookUpSso();
              }}
            >
              <div>
                <label className="label" htmlFor="sso-email">Work email</label>
                <input id="sso-email" className="input" type="email" required autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); setSsoTarget(null); }} placeholder="you@company.com" />
              </div>
              {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
              <button className="btn-primary w-full" disabled={busy}>
                {busy ? "Please wait…" : ssoTarget && !("error" in ssoTarget) ? `Sign in with ${ssoTarget.orgName} SSO` : "Continue"}
              </button>
              <button type="button" className="w-full text-center text-sm text-slate-500 underline" onClick={() => { setSso(false); setError(""); }}>Use a password or Google instead</button>
            </form>
          ) : (
            <>
            <form
              className="mt-6 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => (mode === "login" ? signInWithEmailAndPassword(auth(), email, password) : createUserWithEmailAndPassword(auth(), email, password)));
              }}
            >
              <div>
                <label className="label" htmlFor="email">Email</label>
                <input id="email" className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="password">Password</label>
                <input id="password" className="input" type="password" required minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
              <button className="btn-primary w-full" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
            </form>
            <div className="my-5 flex items-center gap-3 text-xs text-slate-400"><span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" /></div>
            <button className="btn-secondary w-full" disabled={busy} onClick={google}>
              Continue with Google
            </button>
              {mode === "login" && (
                <button className="mt-3 w-full text-center text-sm font-medium text-indigo-600" disabled={busy} onClick={() => { setSso(true); setError(""); }}>
                  Sign in with SSO
                </button>
              )}
            </>
          )}
        </div>
        <p className="mt-5 text-center text-sm text-slate-500">
          {mode === "login" ? (<>New here? <Link className="font-medium text-indigo-600" href={safeNext(next) ? `/signup?next=${encodeURIComponent(next!)}` : "/signup"}>Create an account</Link></>) : (<>Have an account? <Link className="font-medium text-indigo-600" href={safeNext(next) ? `/login?next=${encodeURIComponent(next!)}` : "/login"}>Sign in</Link></>)}
        </p>
      </div>
    </div>
  );
}
