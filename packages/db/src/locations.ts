import { FieldValue } from "firebase-admin/firestore";
import { MAX_LOCATIONS, applyStatus, rollupStatus, type Component, type ComponentStatus, type LocationInput, type PageLocation } from "@systemvigil/core";
import { firestore } from "./admin";
import { refs, withId } from "./refs";
import { rebuildSummary } from "./summary";

export async function listLocations(orgId: string, pageId: string): Promise<PageLocation[]> {
  const snap = await refs.locations(orgId, pageId).orderBy("order").get();
  return snap.docs.map((d) => withId<PageLocation>(d));
}

export async function createLocation(orgId: string, pageId: string, input: LocationInput, now = Date.now()): Promise<string> {
  const existing = await listLocations(orgId, pageId);
  if (existing.length >= MAX_LOCATIONS) throw new Error(`A page can have up to ${MAX_LOCATIONS} locations`);
  const order = existing.length ? Math.max(...existing.map((l) => l.order)) + 1 : 0;
  const ref = await refs.locations(orgId, pageId).add({ ...input, order, createdAt: now } satisfies Omit<PageLocation, "id">);
  await rebuildSummary(orgId, pageId, now);
  return ref.id;
}

export async function updateLocation(orgId: string, pageId: string, id: string, input: LocationInput) {
  await refs.locations(orgId, pageId).doc(id).update({ ...input });
  await rebuildSummary(orgId, pageId);
}

export async function moveLocation(orgId: string, pageId: string, id: string, dir: "up" | "down") {
  const list = await listLocations(orgId, pageId);
  const i = list.findIndex((l) => l.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  const batch = firestore().batch();
  list.forEach((l, k) => {
    const order = k === i ? j : k === j ? i : k;
    if (l.order !== order) batch.update(refs.locations(orgId, pageId).doc(l.id), { order });
  });
  await batch.commit();
  await rebuildSummary(orgId, pageId);
}

/** Delete a location and take it off every component (their status is recomputed from what's left). */
export async function deleteLocation(orgId: string, pageId: string, id: string): Promise<PageLocation | null> {
  const ref = refs.locations(orgId, pageId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const comps = await refs.components(orgId, pageId).where("locationIds", "array-contains", id).get();
  const batch = firestore().batch();
  for (const d of comps.docs) {
    const c = d.data() as Component;
    const locationIds = (c.locationIds ?? []).filter((x) => x !== id);
    const locationStatus = { ...(c.locationStatus ?? {}) };
    delete locationStatus[id];
    batch.update(d.ref, { locationIds, locationStatus, ...worstOf(locationIds, locationStatus, c.status) });
  }
  batch.delete(ref);
  await batch.commit();
  await refs.monitors(orgId).where("locationId", "==", id).get().then((s) => Promise.all(s.docs.map((m) => m.ref.update({ locationId: null }))));
  await rebuildSummary(orgId, pageId);
  return withId<PageLocation>(snap);
}

function worstOf(locationIds: string[], locationStatus: Record<string, ComponentStatus>, fallback: ComponentStatus) {
  return { status: locationIds.length ? rollupStatus(locationIds, locationStatus) : fallback };
}

/**
 * Choose which locations a component runs in. Kept locations keep their status,
 * new ones start at the component's current status.
 */
export async function setComponentLocations(orgId: string, pageId: string, componentId: string, locationIds: string[]) {
  const ref = refs.components(orgId, pageId).doc(componentId);
  const c = (await ref.get()).data() as Component | undefined;
  if (!c) throw new Error("Component not found");
  const valid = new Set((await listLocations(orgId, pageId)).map((l) => l.id));
  const ids = [...new Set(locationIds)].filter((id) => valid.has(id));
  if (!ids.length) {
    await ref.update({ locationIds: [], locationStatus: FieldValue.delete() });
    return;
  }
  const locationStatus = Object.fromEntries(ids.map((id) => [id, c.locationStatus?.[id] ?? c.status]));
  await ref.update({ locationIds: ids, locationStatus, ...worstOf(ids, locationStatus, c.status) });
}

/** Manually set one location's status (or every location's, when locationId is null). */
export async function setManualStatus(orgId: string, pageId: string, componentId: string, status: ComponentStatus, locationId: string | null) {
  const ref = refs.components(orgId, pageId).doc(componentId);
  const c = (await ref.get()).data() as Component | undefined;
  if (!c) throw new Error("Component not found");
  if (locationId && !(c.locationIds ?? []).includes(locationId)) throw new Error("That component doesn't run in that location");
  await ref.update(applyStatus(c, status, locationId ? [locationId] : undefined));
  return c;
}
