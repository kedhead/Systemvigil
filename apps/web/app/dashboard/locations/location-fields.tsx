"use client";
import { useRef } from "react";
import type { PageLocation } from "@systemvigil/core";

/** Common regions, to save looking up coordinates. Approximate city centres. */
const PRESETS: Array<[string, string, number, number]> = [
  ["US East", "N. Virginia", 38.9, -77.4],
  ["US Central", "Iowa", 41.6, -93.6],
  ["US West", "Oregon", 45.6, -121.2],
  ["US West", "California", 37.4, -122.1],
  ["Canada", "Montréal", 45.5, -73.6],
  ["Brazil", "São Paulo", -23.5, -46.6],
  ["EU West", "Ireland", 53.3, -6.3],
  ["EU West", "London", 51.5, -0.1],
  ["EU Central", "Frankfurt", 50.1, 8.7],
  ["EU North", "Stockholm", 59.3, 18.1],
  ["Middle East", "Bahrain", 26.1, 50.6],
  ["India", "Mumbai", 19.1, 72.9],
  ["Asia Pacific", "Singapore", 1.35, 103.8],
  ["Asia Pacific", "Tokyo", 35.7, 139.7],
  ["Asia Pacific", "Seoul", 37.6, 127.0],
  ["Australia", "Sydney", -33.9, 151.2],
  ["Africa", "Cape Town", -33.9, 18.4],
];

export function LocationFields({ location }: { location?: PageLocation }) {
  const ref = useRef<HTMLDivElement>(null);
  const pick = (i: number) => {
    const p = PRESETS[i];
    const root = ref.current;
    if (!p || !root) return;
    const set = (n: string, v: string) => {
      const el = root.querySelector<HTMLInputElement>(`input[name=${n}]`);
      if (el) el.value = v;
    };
    if (!root.querySelector<HTMLInputElement>("input[name=name]")?.value) set("name", p[0]);
    set("detail", p[1]);
    set("lat", String(p[2]));
    set("lng", String(p[3]));
  };
  return (
    <div ref={ref} className="space-y-3">
      <div>
        <label className="label">Start from a common region <span className="font-normal text-slate-400">(optional)</span></label>
        <select className="input" defaultValue="" onChange={(e) => pick(Number(e.target.value))}>
          <option value="" disabled>Choose…</option>
          {PRESETS.map((p, i) => <option key={i} value={i}>{p[0]} · {p[1]}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Name</label>
          <input name="name" className="input" defaultValue={location?.name} placeholder="e.g. US East, London office" required />
        </div>
        <div>
          <label className="label">Detail <span className="font-normal text-slate-400">(optional)</span></label>
          <input name="detail" className="input" defaultValue={location?.detail} placeholder="e.g. N. Virginia" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Latitude</label>
          <input name="lat" type="number" step="any" min={-90} max={90} className="input" defaultValue={location?.lat ?? ""} placeholder="38.9" />
        </div>
        <div>
          <label className="label">Longitude</label>
          <input name="lng" type="number" step="any" min={-180} max={180} className="input" defaultValue={location?.lng ?? ""} placeholder="-77.4" />
        </div>
      </div>
      <p className="hint">Coordinates place it on the map. Leave them empty to list it without a pin.</p>
    </div>
  );
}
