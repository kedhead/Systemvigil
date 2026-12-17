import type { PageLocation } from "@systemvigil/core";

/** Optional "only in these locations" chips for incidents and maintenance. Renders nothing without locations. */
export function LocationPicker({ locations, selected = [] }: { locations: PageLocation[]; selected?: string[] }) {
  if (!locations.length) return null;
  return (
    <div>
      <span className="label">Only in these locations <span className="font-normal text-slate-400">(nothing picked = everywhere)</span></span>
      <div className="flex flex-wrap gap-2">
        {locations.map((l) => (
          <label key={l.id} className="cursor-pointer">
            <input type="checkbox" name="locationIds" value={l.id} defaultChecked={selected.includes(l.id)} className="peer sr-only" />
            <span className="inline-block rounded-full border border-slate-200 px-3 py-1 text-sm text-slate-600 peer-checked:border-indigo-500 peer-checked:bg-indigo-50 peer-checked:text-indigo-700 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-400">
              {l.name}
            </span>
          </label>
        ))}
      </div>
      <p className="hint">Components that also run elsewhere stay as they are in their other locations.</p>
    </div>
  );
}
