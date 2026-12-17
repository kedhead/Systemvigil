import { requireSession } from "@/lib/session";
import { loadComponents } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ConfirmButton, SubmitButton } from "@/components/action-form";
import { StatusBadge, timeAgo } from "@/components/status";
import { PlanNote } from "@/components/plan-note";
import { getEntitlements, listExternalSources } from "@systemvigil/db";
import { MAX_EXTERNAL_SOURCES, cheapestPlanWith, hasFeature } from "@systemvigil/core";
import { AddServiceForm } from "./add-service-form";
import { removeExternalSource, toggleExternalSource } from "./actions";

export const metadata = { title: "Third-party services" };

export default async function Page() {
  const s = await requireSession();
  const [sources, { components }, plan] = await Promise.all([listExternalSources(s.orgId, s.pageId), loadComponents(s), getEntitlements(s.orgId)]);
  const allowed = hasFeature(plan, "externalMonitoring");
  const compName = new Map(components.map((c) => [c.id, c.name]));
  return (
    <>
      <PageHeader
        title="Third-party services"
        description="Follow the status pages of services you depend on, like GitHub, Cloudflare or Twilio. When they have trouble, your component shows it, and an incident can open and close for you."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <section className="card overflow-hidden">
          {sources.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-slate-500">Not following any services yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {sources.map((x) => (
                <li key={x.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-3">
                    {x.enabled && x.lastVendorStatus ? <StatusBadge status={x.lastVendorStatus} /> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold uppercase text-slate-600">{x.enabled ? "waiting" : "paused"}</span>}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{x.vendorName}{x.vendorComponentName ? ` · ${x.vendorComponentName}` : ""}</div>
                      <div className="truncate text-xs text-slate-500">
                        <a href={x.url} target="_blank" rel="noreferrer" className="hover:underline">{x.url.replace(/^https:\/\//, "")}</a> → {compName.get(x.componentId) ?? "?"} · {x.autoIncident ? "opens incidents" : "status only"}
                      </div>
                    </div>
                    <div className="text-right text-xs text-slate-500">{x.lastCheckedAt ? `Checked ${timeAgo(x.lastCheckedAt)}` : "Not checked yet"}</div>
                  </div>
                  {x.lastError && <p className="mt-2 rounded-md bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">{x.lastError}. Your component keeps its last known status.</p>}
                  <div className="mt-3 flex flex-wrap gap-2 text-xs">
                    <form action={toggleExternalSource}>
                      <input type="hidden" name="id" value={x.id} />
                      <input type="hidden" name="enabled" value={String(!x.enabled)} />
                      <SubmitButton className="btn-secondary !px-2.5 !py-1 !text-xs">{x.enabled ? "Pause" : "Resume"}</SubmitButton>
                    </form>
                    <form action={removeExternalSource}>
                      <input type="hidden" name="id" value={x.id} />
                      <ConfirmButton className="btn-danger !px-2.5 !py-1 !text-xs" message="Stop following this service?">Stop following</ConfirmButton>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card h-fit p-5">
          <h2 className="mb-1 font-semibold">Follow a service</h2>
          <p className="mb-3 text-xs text-slate-500">{sources.length} of {MAX_EXTERNAL_SOURCES} · checked every 5 minutes</p>
          {!allowed ? (
            <PlanNote>Third-party service monitoring is part of the {cheapestPlanWith("externalMonitoring").name} plan.</PlanNote>
          ) : components.length === 0 ? (
            <p className="text-sm text-slate-500">Add a component first.</p>
          ) : sources.length >= MAX_EXTERNAL_SOURCES ? (
            <p className="text-sm text-slate-500">You&apos;re following the maximum number of services.</p>
          ) : (
            <AddServiceForm components={components.map((c) => ({ id: c.id, name: c.name }))} />
          )}
        </section>
      </div>
    </>
  );
}
