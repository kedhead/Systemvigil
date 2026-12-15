import type { Component, ComponentGroup } from "@systemvigil/core";

export function ComponentPicker({ groups, components, selected = [], name = "componentIds" }: { groups: ComponentGroup[]; components: Component[]; selected?: string[]; name?: string }) {
  const sections: Array<{ title: string | null; items: Component[] }> = [
    { title: null, items: components.filter((c) => !c.groupId || !groups.some((g) => g.id === c.groupId)) },
    ...groups.map((g) => ({ title: g.name, items: components.filter((c) => c.groupId === g.id) })),
  ].filter((s) => s.items.length);
  if (!components.length) return <p className="text-sm text-slate-500">No components yet.</p>;
  return (
    <div className="max-h-64 space-y-3 overflow-y-auto rounded-lg border border-slate-200 p-3">
      {sections.map((s, i) => (
        <div key={i}>
          {s.title && <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">{s.title}</div>}
          <div className="grid gap-1 sm:grid-cols-2">
            {s.items.map((c) => (
              <label key={c.id} className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-slate-50">
                <input type="checkbox" name={name} value={c.id} defaultChecked={selected.includes(c.id)} className="accent-indigo-600" />
                {c.name}
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
