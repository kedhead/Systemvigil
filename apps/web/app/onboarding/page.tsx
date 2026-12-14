import { redirect } from "next/navigation";
import { getUserContext } from "@systemvigil/db";
import { getAuthUser } from "@/lib/session";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Logo } from "@/components/status";
import { onboard } from "./actions";

export const metadata = { title: "Set up your status page" };

export default async function Page() {
  const user = await getAuthUser();
  if (!user) redirect("/login");
  if (await getUserContext(user.uid)) redirect("/dashboard");
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-indigo-50 to-slate-50 px-4">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center text-lg"><Logo /></div>
        <div className="card p-7">
          <h1 className="text-xl font-semibold">Set up your status page</h1>
          <p className="mt-1 text-sm text-slate-500">You can change all of this later.</p>
          <ActionForm action={onboard} className="mt-6 space-y-4">
            <div>
              <label className="label" htmlFor="orgName">Company or team name</label>
              <input id="orgName" name="orgName" className="input" required placeholder="Acme Inc." />
            </div>
            <div>
              <label className="label" htmlFor="pageName">Status page title</label>
              <input id="pageName" name="pageName" className="input" placeholder="Acme Status" />
            </div>
            <div>
              <label className="label" htmlFor="slug">Page address</label>
              <div className="flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/20">
                <span className="pl-3 text-sm text-slate-400">/s/</span>
                <input id="slug" name="slug" className="w-full rounded-lg bg-transparent px-1 py-2 text-sm outline-none" required pattern="[a-z0-9][a-z0-9\-]*[a-z0-9]" minLength={3} maxLength={40} placeholder="acme" />
              </div>
              <p className="hint">Lowercase letters, numbers and dashes. Custom domains come later.</p>
            </div>
            <SubmitButton className="btn-primary w-full" pendingText="Creating…">Create status page</SubmitButton>
          </ActionForm>
        </div>
      </div>
    </div>
  );
}
