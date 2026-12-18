import { ActionForm, SubmitButton } from "@/components/action-form";
import { loadPublic } from "@/lib/public";
import { redeemAccess } from "../../actions";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

/** The emailed link lands here; a button press (not the GET) signs in, so link scanners can't use it up. */
export default async function VerifyPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ t?: string }> }) {
  const [{ slug }, { t = "" }] = await Promise.all([params, searchParams]);
  const { summary } = await loadPublic(slug);
  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-xl font-semibold">View {summary.page.name} status</h1>
      <p className="mt-1 text-sm text-slate-500">You&apos;ll stay signed in on this device for 30 days.</p>
      <ActionForm action={redeemAccess} className="mt-6">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="t" value={t} />
        <SubmitButton className="btn w-full bg-brand text-white hover:opacity-90" pendingText="Signing in…">Continue to status page</SubmitButton>
      </ActionForm>
      <a href={`/s/${slug}/access`} className="mt-4 inline-block text-sm text-slate-500 underline">Ask for a new link</a>
    </div>
  );
}
