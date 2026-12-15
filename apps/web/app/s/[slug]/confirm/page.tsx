import { ActionForm, SubmitButton } from "@/components/action-form";
import { loadPublic } from "@/lib/public";
import { confirm } from "../actions";

export default async function ConfirmPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ id?: string; t?: string }> }) {
  const { slug } = await params;
  const { id = "", t = "" } = await searchParams;
  const { summary } = await loadPublic(slug);
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-xl font-semibold">Confirm your subscription</h1>
      <p className="mt-1 text-sm text-slate-500">Start getting {summary.page.name} status updates by email.</p>
      <ActionForm action={confirm} className="mt-6">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="t" value={t} />
        <SubmitButton className="btn bg-brand text-white hover:opacity-90" pendingText="Confirming…">Confirm subscription</SubmitButton>
      </ActionForm>
    </div>
  );
}
