import { loadPublic } from "@/lib/public";
import { smsOffered } from "@systemvigil/db";
import { SubscribeChoice } from "./choice";

export default async function SubscribePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { summary, orgId } = await loadPublic(slug);
  const canText = await smsOffered(orgId);
  const known = new Set(summary.groups.map((g) => g.id));
  const sections = [
    { id: null as string | null, name: "", items: summary.components.filter((c) => !c.groupId || !known.has(c.groupId)) },
    ...summary.groups.map((g) => ({ id: g.id as string | null, name: g.name, items: summary.components.filter((c) => c.groupId === g.id) })),
  ].filter((x) => x.items.length);
  const scope = summary.components.length > 1 ? (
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
  ) : null;
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-7 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <SubscribeChoice slug={slug} pageName={summary.page.name} canText={canText} scope={scope} />
    </div>
  );
}
