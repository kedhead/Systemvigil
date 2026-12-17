import "server-only";
import { geoEqualEarth, geoPath } from "d3-geo";
import { feature } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import land110 from "world-atlas/land-110m.json";
import { STATUS_LABELS, type ComponentStatus, type PageLocation } from "@systemvigil/core";
import { StatusDot } from "@/components/status";

const W = 960;
const H = 440;

// Same hues as the status dots (Tailwind 500s), as fills for SVG.
const FILL: Record<ComponentStatus, string> = {
  operational: "#10b981",
  degraded: "#facc15",
  partial_outage: "#f97316",
  major_outage: "#f43f5e",
  maintenance: "#0ea5e9",
};

// Built once per server instance: the projection and the land outline never change.
const projection = geoEqualEarth().fitExtent(
  [[8, 8], [W - 8, H - 8]],
  { type: "Feature", properties: {}, geometry: { type: "MultiPoint", coordinates: [[-170, 78], [180, 78], [-170, -56], [180, -56]] } },
);
const topo = land110 as unknown as Topology<{ land: GeometryCollection }>;
const LAND = geoPath(projection)(feature(topo, topo.objects.land)) ?? "";

export function LocationMap({ locations, status }: { locations: PageLocation[]; status: Record<string, { status: ComponentStatus; components: number }> }) {
  const placed = locations
    .filter((l) => l.lat !== null && l.lng !== null)
    .map((l) => ({ l, xy: projection([l.lng!, l.lat!]), s: status[l.id]?.status ?? "operational" }))
    .filter((p): p is typeof p & { xy: [number, number] } => !!p.xy);
  // Draw healthy places first so problems sit on top where markers overlap.
  const order: ComponentStatus[] = ["operational", "maintenance", "degraded", "partial_outage", "major_outage"];
  placed.sort((a, b) => order.indexOf(a.s) - order.indexOf(b.s));

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {placed.length > 0 && (
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Map of locations and their status">
          <path d={LAND} className="fill-slate-100 dark:fill-slate-800" />
          {placed.map(({ l, xy, s }) => (
            <g key={l.id} transform={`translate(${xy[0].toFixed(1)},${xy[1].toFixed(1)})`}>
              <title>{`${l.name}: ${STATUS_LABELS[s]}`}</title>
              {s !== "operational" && <circle r={16} fill={FILL[s]} opacity={0.2} />}
              <circle r={7} fill={FILL[s]} className="stroke-white dark:stroke-slate-900" strokeWidth={2} />
            </g>
          ))}
        </svg>
      )}
      <ul className="grid gap-x-6 gap-y-2 border-t border-slate-100 px-5 py-4 text-sm sm:grid-cols-2 dark:border-slate-800">
        {locations.map((l) => {
          const s = status[l.id]?.status ?? "operational";
          return (
            <li key={l.id} className="flex items-center gap-2">
              <StatusDot status={s} />
              <span className="font-medium">{l.name}</span>
              {l.detail && <span className="truncate text-xs text-slate-500">{l.detail}</span>}
              <span className="ml-auto shrink-0 text-xs text-slate-500">{STATUS_LABELS[s]}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
