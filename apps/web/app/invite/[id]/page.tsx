import Link from "next/link";
import { getUserContext, viewInvite } from "@systemvigil/db";
import { getAuthUser } from "@/lib/session";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Logo } from "@/components/status";
import { SignOutButton } from "@/components/sign-out";
import { accept } from "./actions";

export const metadata = { title: "Join your team" };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-indigo-50 to-slate-50 px-4">
      <div className="w-full max-w-md">
        <Link href="/" className="mb-8 flex justify-center text-lg"><Logo /></Link>
        <div className="card p-7">{children}</div>
      </div>
    </div>
  );
}

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const [{ id }, { t = "" }] = await Promise.all([params, searchParams]);
  const view = await viewInvite(id, t);
  if (view.state === "invalid") {
    return <Shell><h1 className="text-xl font-semibold">This link doesn&apos;t work</h1><p className="mt-2 text-sm text-slate-500">Check that you used the whole link from the email, or ask for a new invitation.</p></Shell>;
  }
  if (view.state !== "open") {
    return (
      <Shell>
        <h1 className="text-xl font-semibold">{view.state === "expired" ? "This invitation has expired" : "This invitation was already used"}</h1>
        <p className="mt-2 text-sm text-slate-500">
          {view.state === "expired" ? `Ask someone at ${view.orgName} to send you a new one.` : <>If that was you, <Link className="text-indigo-600" href="/dashboard">open your dashboard</Link>.</>}
        </p>
      </Shell>
    );
  }

  const { invite, orgName, pageName } = view;
  const next = `/invite/${id}?t=${encodeURIComponent(t)}`;
  const user = await getAuthUser();
  const ctx = user ? await getUserContext(user.uid) : null;
  const wrongEmail = user && user.email.toLowerCase() !== invite.email;
  const otherOrg = ctx && ctx.orgId !== invite.orgId;

  return (
    <Shell>
      <h1 className="text-xl font-semibold">Join {orgName}</h1>
      <p className="mt-2 text-sm text-slate-600">
        {invite.invitedByEmail} invited <span className="font-medium">{invite.email}</span> to help run the {pageName} status page as {invite.role === "admin" ? "an admin" : "a member"}.
      </p>
      <div className="mt-6">
        {!user ? (
          <div className="grid gap-2">
            <Link className="btn-primary text-center" href={`/signup?next=${encodeURIComponent(next)}`}>Create an account</Link>
            <Link className="btn-secondary text-center" href={`/login?next=${encodeURIComponent(next)}`}>I already have an account</Link>
            <p className="hint text-center">Use {invite.email}.</p>
          </div>
        ) : wrongEmail ? (
          <div className="space-y-3 text-sm">
            <p className="rounded-lg bg-amber-50 p-3 text-amber-900">You&apos;re signed in as {user.email}. This invitation is for {invite.email}. Sign out, then open the link again and sign in with that address.</p>
            <SignOutButton />
          </div>
        ) : otherOrg ? (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Your account already belongs to another organization. For now each account can be in one organization. Leave it from its Members page first, or sign up with a different address.</p>
        ) : (
          <ActionForm action={accept}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="t" value={t} />
            <SubmitButton className="btn-primary w-full" pendingText="Joining…">Accept and open the dashboard</SubmitButton>
          </ActionForm>
        )}
      </div>
    </Shell>
  );
}
