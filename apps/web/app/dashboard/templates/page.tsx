import Link from "next/link";
import { listTemplates } from "@systemvigil/db";
import type { Template, TemplateKind } from "@systemvigil/core";
import { requireSession } from "@/lib/session";
import { loadPage } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ImpactSelect, IncidentStatusRadios } from "@/components/incident-fields";
import { RichEditor } from "@/components/rich-editor";
import { RichText } from "@/components/rich-text";
import { removeTpl, saveTpl } from "./actions";

export const metadata = { title: "Templates" };

const KIND_LABEL: Record<TemplateKind, string> = { incident: "new incident", update: "incident update", maintenance: "maintenance" };

function TemplateForm({ t, slug }: { t?: Template; slug: string }) {
  return (
    <ActionForm action={saveTpl} className="space-y-4" resetOnSuccess={!t}>
      {t && <input type="hidden" name="id" value={t.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Template name</label>
          <input name="name" className="input" defaultValue={t?.name} placeholder="e.g. Investigating API errors" required />
        </div>
        <div>
          <label className="label">Used for</label>
          <select name="kind" className="input" defaultValue={t?.kind ?? "incident"}>
            <option value="incident">New incidents</option>
            <option value="update">Incident updates (follow-ups)</option>
            <option value="maintenance">Maintenance</option>
          </select>
        </div>
      </div>
      <div>
        <label className="label">Title <span className="font-normal text-slate-400">(not used for incident updates)</span></label>
        <input name="title" className="input" defaultValue={t?.title} placeholder="Elevated error rates on the API" />
      </div>
      <div>
        <span className="label">Message</span>
        <RichEditor name="body" slug={slug} initial={t?.body} allowFiles={false} placeholder="We're investigating…" />
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-xs text-slate-500">Incident status and impact (incidents and updates)</summary>
        <div className="mt-3 space-y-3">
          <IncidentStatusRadios value={t?.status} />
          <ImpactSelect value={t?.impact} />
        </div>
      </details>
      <SubmitButton>{t ? "Save template" : "Add template"}</SubmitButton>
    </ActionForm>
  );
}

export default async function Page() {
  const s = await requireSession();
  const [templates, page] = await Promise.all([listTemplates(s.orgId), loadPage(s)]);
  const editor = s.role !== "member";
  return (
    <>
      <PageHeader title="Templates" description="Saved wording for new incidents, follow-up updates and maintenance, so posting under pressure takes seconds." />
      <div className="grid gap-6 lg:grid-cols-[1fr_440px]">
        <div className="space-y-4">
          {templates.length === 0 && <div className="card p-8 text-center text-sm text-slate-500">No templates yet.</div>}
          {templates.map((t) => (
            <section key={t.id} className="card p-5">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{t.name} <span className="ml-1 text-xs font-normal text-slate-500">{KIND_LABEL[t.kind] ?? t.kind}</span></h2>
                  {t.title && <p className="text-sm text-slate-600">{t.title}</p>}
                </div>
                {t.kind === "update" ? (
                  <span className="text-xs text-slate-400">Pick it under &ldquo;Post an update&rdquo; on an open incident</span>
                ) : (
                  <Link href={`/dashboard/${t.kind === "incident" ? "incidents" : "maintenance"}/new?template=${t.id}`} className="btn-secondary !py-1 !text-xs">Use</Link>
                )}
                {editor && (
                  <form action={removeTpl}><input type="hidden" name="id" value={t.id} /><ConfirmButton className="btn-danger !py-1 !text-xs" message={`Delete ${t.name}?`}>Delete</ConfirmButton></form>
                )}
              </div>
              <RichText body={t.body} message="" slug={page.slug} className="mt-3 text-sm text-slate-700" />
              {editor && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-slate-500">Edit</summary>
                  <div className="mt-4"><TemplateForm t={t} slug={page.slug} /></div>
                </details>
              )}
            </section>
          ))}
        </div>
        {editor && (
          <section className="card h-fit p-5">
            <h2 className="mb-4 font-semibold">New template</h2>
            <TemplateForm slug={page.slug} />
          </section>
        )}
      </div>
    </>
  );
}
