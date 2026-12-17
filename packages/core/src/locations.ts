/**
 * Locations ("containers"): one component can run in several places, each with
 * its own status. A component's own status is always the worst of its locations.
 */
import { z } from "zod";
import { STATUS_SEVERITY, type Component, type ComponentStatus, type Incident, type PageLocation, type Maintenance } from "./types";

export const MAX_LOCATIONS = 100;

export const locationInputSchema = z
  .object({
    name: z.string().trim().min(1, "Give the location a name").max(60),
    detail: z.string().trim().max(60),
    lat: z.number().min(-90).max(90).nullable(),
    lng: z.number().min(-180).max(180).nullable(),
  })
  .refine((v) => (v.lat === null) === (v.lng === null), { message: "Enter both latitude and longitude, or neither", path: ["lng"] });
export type LocationInput = z.infer<typeof locationInputSchema>;

const worse = (a: ComponentStatus, b: ComponentStatus) => (STATUS_SEVERITY[b] > STATUS_SEVERITY[a] ? b : a);

type Comp = Pick<Component, "status" | "locationIds" | "locationStatus">;

export function hasLocations(c: Pick<Component, "locationIds">): boolean {
  return (c.locationIds?.length ?? 0) > 0;
}

/** Worst status across a component's locations. */
export function rollupStatus(locationIds: string[], locationStatus: Record<string, ComponentStatus>): ComponentStatus {
  return locationIds.map((id) => locationStatus[id] ?? "operational").reduce(worse, "operational" as ComponentStatus);
}

/** The status at each of the component's locations (missing = operational). */
export function statusByLocation(c: Comp): Record<string, ComponentStatus> {
  return Object.fromEntries((c.locationIds ?? []).map((id) => [id, c.locationStatus?.[id] ?? "operational"]));
}

/** Which of the component's locations an incident or maintenance touches. */
export function touchedLocations(c: Pick<Component, "locationIds">, targetLocationIds: string[] | undefined): string[] {
  const mine = c.locationIds ?? [];
  if (!targetLocationIds?.length) return mine;
  return mine.filter((id) => targetLocationIds.includes(id));
}

/** Does an item that targets these locations affect this component at all? */
export function affectsComponent(c: Pick<Component, "locationIds">, targetLocationIds: string[] | undefined): boolean {
  if (!hasLocations(c) || !targetLocationIds?.length) return true;
  return touchedLocations(c, targetLocationIds).length > 0;
}

/**
 * Set a status on a component, at some of its locations or all of them.
 * Returns the fields to write: always `status`, plus `locationStatus` for located components.
 */
export function applyStatus(c: Comp, status: ComponentStatus, targetLocationIds?: string[]): Pick<Component, "status"> & { locationStatus?: Record<string, ComponentStatus> } {
  if (!hasLocations(c)) return { status };
  const next = statusByLocation(c);
  for (const id of touchedLocations(c, targetLocationIds)) next[id] = status;
  return { status: Object.values(next).reduce(worse, "operational" as ComponentStatus), locationStatus: next };
}

/**
 * Status from open incidents and in-progress maintenance, per location where the
 * component has them. Internal items must already be filtered out.
 */
export function derivedStatus(
  componentId: string,
  c: Comp,
  incidents: Array<Pick<Incident, "componentIds" | "componentStatus" | "locationIds">>,
  maints: Array<Pick<Maintenance, "componentIds" | "locationIds">>,
): Pick<Component, "status"> & { locationStatus?: Record<string, ComponentStatus> } {
  const at = (locs: string[] | undefined, where: string | null) => where === null || !locs?.length || locs.includes(where);
  const one = (where: string | null): ComponentStatus => {
    let s: ComponentStatus = "operational";
    if (maints.some((m) => m.componentIds.includes(componentId) && at(m.locationIds, where))) s = "maintenance";
    for (const i of incidents) if (i.componentIds.includes(componentId) && at(i.locationIds, where)) s = worse(s, i.componentStatus);
    return s;
  };
  if (!hasLocations(c)) return { status: one(null) };
  const locationStatus = Object.fromEntries(c.locationIds!.map((id) => [id, one(id)]));
  return { status: Object.values(locationStatus).reduce(worse, "operational" as ComponentStatus), locationStatus };
}

/** Worst status at each location across the components there, for the map. */
export function locationRollup(
  locations: Pick<PageLocation, "id">[],
  components: Comp[],
): Record<string, { status: ComponentStatus; components: number }> {
  const out: Record<string, { status: ComponentStatus; components: number }> = Object.fromEntries(locations.map((l) => [l.id, { status: "operational" as ComponentStatus, components: 0 }]));
  for (const c of components) {
    for (const [id, s] of Object.entries(statusByLocation(c))) {
      const r = out[id];
      if (!r) continue;
      r.components += 1;
      r.status = worse(r.status, s);
    }
  }
  return out;
}

/** "API (US East, EU West)" style text for notifications. */
export function locationSuffix(targetLocationIds: string[] | undefined, locations: Pick<PageLocation, "id" | "name">[]): string {
  if (!targetLocationIds?.length) return "";
  const names = targetLocationIds.map((id) => locations.find((l) => l.id === id)?.name).filter(Boolean);
  return names.length ? ` (${names.join(", ")})` : "";
}
