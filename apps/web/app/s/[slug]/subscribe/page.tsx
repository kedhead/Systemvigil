import { loadPublic } from "@/lib/public";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { subscribe } from "../actions";

export default async function SubscribePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { summary } = await loadPublic(slug);
  const known = new Set(summary.groups.map((g) => g.id));
  const sections = [
    { id: null as string | null, name: "", items: summary.components.filter((c) => !c.groupId || !known.has(c.groupId)) },
    ...summary.groups.map((g) => ({ id: g.id as string | null, name: g.name, items: summary.components.filter((c) => c.groupId === g.id) })),
  ].filter((x) => x.items.length);
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <h1 className="text-xl font-semibold">Get status updates by email</h1>
      <p className="mt-1 text-sm text-slate-500">We&apos;ll email you when {summary.page.name} has an incident or scheduled maintenance.</p>
      <ActionForm action={subscribe} className="mt-6 space-y-5" resetOnSuccess>
        <input type="hidden" name="slug" value={slug} />
        <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
        <div>
          <label className="label dark:text-slate-300" htmlFor="email">Email</label>
          <input id="email" name="email" type="email" required className="input dark:border-slate-700 dark:bg-slate-950" placeholder="you@company.com" />
        </div>
        {summary.components.length > 1 && (
          <fieldset>
            <legend className="label dark:text-slate-300">Only notify me about <span className="font-normal text-slate-400">(leave empty for everything)</span></legend>
            {sections.map((sec) => (
              <div key={sec.id ?? "none"} className="mb-2">
                {sec.id && (
                  <label className="flex items-center gap-2 px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    <input type="checkbox" name="groupIds" value={sec.id} style={{ accentColor: "var(--brand)" }} /> All of {sec.name}
                  </label>
                )}
                <div className={`grid gap-1 sm:grid-cols-2 ${sec.id ? "pl-4" : ""}`}>
                  {sec.items.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-50 dark:hover:bg-slate-800">
                      <input type="checkbox" name="componentIds" value={c.id} style={{ accentColor: "var(--brand)" }} /> {c.name}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        )}
        <SubmitButton className="btn w-full bg-brand text-white hover:opacity-90" pendingText="Subscribing…">
          Subscribe
        </SubmitButton>
      </ActionForm>
    </div>
  );
}
