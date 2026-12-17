import Link from "next/link";
import { cheapestPlanWith, hasFeature, locationRollup } from "@systemvigil/core";
import { getEntitlements } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { loadComponents, loadLocations } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { PlanNote } from "@/components/plan-note";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { LocationMap } from "@/components/location-map";
import { LocationFields } from "./location-fields";
import { removeLocation, reorderLocation, saveLocation } from "./actions";

export const metadata = { title: "Locations" };

export default async function Page() {
  const s = await requireSession();
  const description = "Regions, data centers or offices your components run in. Each component gets a status per location, and Pro pages show a map.";
  if (s.role === "member") {
    return (
      <>
        <PageHeader title="Locations" description={description} />
        <div className="card p-6 text-sm text-slate-600">Only owners and admins can manage locations.</div>
      </>
    );
  }
  const [locations, { components }, plan] = await Promise.all([loadLocations(s), loadComponents(s), getEntitlements(s.orgId)]);
  const rollup = locationRollup(locations, components);
  const mapOn = hasFeature(plan, "locationMap");
  const allowed = hasFeature(plan, "containers");

  return (
    <>
      <PageHeader title="Locations" description={description} />
      {!allowed && <div className="mb-4"><PlanNote>Locations aren&apos;t part of your current plan.</PlanNote></div>}
      <div className="grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-4">
          {locations.length === 0 ? (
            <div className="card p-8 text-center text-sm text-slate-500">
              No locations yet. Add one per region or site, then tick where each component runs on the{" "}
              <Link href="/dashboard/components" className="text-indigo-600 hover:underline">Components</Link> page.
            </div>
          ) : (
            <section className="card divide-y divide-slate-100">
              {locations.map((l, i) => (
                <div key={l.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">{l.name} {l.detail && <span className="text-sm font-normal text-slate-500">· {l.detail}</span>}</div>
                      <div className="text-xs text-slate-500">
                        {rollup[l.id]?.components ?? 0} component{rollup[l.id]?.components === 1 ? "" : "s"} ·{" "}
                        {l.lat !== null && l.lng !== null ? `${l.lat.toFixed(2)}, ${l.lng.toFixed(2)}` : "not on the map"}
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <form action={reorderLocation}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="dir" value="up" /><button className="btn-secondary !px-2 !py-1 !text-xs" disabled={i === 0} aria-label={`Move ${l.name} up`}>↑</button></form>
                      <form action={reorderLocation}><input type="hidden" name="id" value={l.id} /><input type="hidden" name="dir" value="down" /><button className="btn-secondary !px-2 !py-1 !text-xs" disabled={i === locations.length - 1} aria-label={`Move ${l.name} down`}>↓</button></form>
                    </div>
                    <form action={removeLocation}>
                      <input type="hidden" name="id" value={l.id} />
                      <ConfirmButton className="btn-danger !py-1 !text-xs" message={`Delete ${l.name}? Components stop running there and keep their other locations.`}>Delete</ConfirmButton>
                    </form>
                  </div>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-slate-500">Edit</summary>
                    <ActionForm action={saveLocation} className="mt-3 space-y-3">
                      <input type="hidden" name="id" value={l.id} />
                      <LocationFields location={l} />
                      <SubmitButton>Save</SubmitButton>
                    </ActionForm>
                  </details>
                </div>
              ))}
            </section>
          )}
          {locations.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-400">Status page map{mapOn ? "" : " (preview)"}</p>
              {!mapOn && <div className="mb-3"><PlanNote>The map on your status page is part of the {cheapestPlanWith("locationMap").name} plan. Per-location status works on every plan.</PlanNote></div>}
              <LocationMap locations={locations} status={rollup} />
            </div>
          )}
        </div>
        {allowed && (
          <section className="card h-fit p-5">
            <h2 className="mb-4 font-semibold">New location</h2>
            <ActionForm action={saveLocation} className="space-y-3" resetOnSuccess>
              <LocationFields />
              <SubmitButton>Add location</SubmitButton>
            </ActionForm>
          </section>
        )}
      </div>
    </>
  );
}
