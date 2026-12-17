"use server";
import { revalidatePath } from "next/cache";
import { componentInputSchema, COMPONENT_STATUSES, type ComponentStatus } from "@systemvigil/core";
import { deleteExternalSourcesForComponent, firestore, rebuildSummary, refs, setComponentLocations, setManualStatus } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

async function done(orgId: string, pageId: string) {
  await rebuildSummary(orgId, pageId);
  revalidatePath("/dashboard", "layout");
}

export async function addComponent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const input = componentInputSchema.parse({
      name: str(fd, "name"),
      description: str(fd, "description"),
      groupId: str(fd, "groupId") || null,
      status: "operational",
    });
    const col = refs.components(s.orgId, s.pageId);
    const count = (await col.count().get()).data().count;
    const ref = await col.add({ ...input, order: count, recentUptime: {}, createdAt: Date.now() });
    await audit(s, "component.created", { type: "component", id: ref.id, name: input.name });
    await done(s.orgId, s.pageId);
    return `Added ${input.name}`;
  });
}

export async function addGroup(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const name = str(fd, "name");
    if (!name) throw new Error("Enter a group name");
    const col = refs.groups(s.orgId, s.pageId);
    const count = (await col.count().get()).data().count;
    const ref = await col.add({ name, order: count });
    await audit(s, "group.created", { type: "group", id: ref.id, name });
    await done(s.orgId, s.pageId);
    return `Added group ${name}`;
  });
}

export async function setComponentStatus(fd: FormData) {
  const s = await requireEditor();
  const status = str(fd, "status") as ComponentStatus;
  if (!COMPONENT_STATUSES.includes(status)) throw new Error("Bad status");
  const locationId = str(fd, "locationId") || null;
  const before = await setManualStatus(s.orgId, s.pageId, str(fd, "id"), status, locationId);
  const locName = locationId ? (await refs.locations(s.orgId, s.pageId).doc(locationId).get()).data()?.name ?? null : null;
  await audit(s, "component.status_changed", { type: "component", id: str(fd, "id"), name: before.name }, {
    from: locationId ? before.locationStatus?.[locationId] ?? before.status : before.status, to: status, ...(locName ? { location: locName } : {}),
  });
  await done(s.orgId, s.pageId);
}

export async function setLocations(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const ids = list(fd, "locationIds");
    await setComponentLocations(s.orgId, s.pageId, str(fd, "id"), ids);
    const name = (await refs.components(s.orgId, s.pageId).doc(str(fd, "id")).get()).data()?.name;
    await audit(s, "component.locations_changed", { type: "component", id: str(fd, "id"), name }, { locations: ids.length });
    await done(s.orgId, s.pageId);
    return ids.length ? `Runs in ${ids.length} location${ids.length === 1 ? "" : "s"}` : "Now one global component";
  });
}

export async function updateComponent(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const name = str(fd, "name");
    if (!name) throw new Error("Name is required");
    await refs.components(s.orgId, s.pageId).doc(str(fd, "id")).update({
      name,
      description: str(fd, "description"),
      groupId: str(fd, "groupId") || null,
    });
    await audit(s, "component.edited", { type: "component", id: str(fd, "id"), name });
    await done(s.orgId, s.pageId);
    return "Saved";
  });
}

export async function deleteComponent(fd: FormData) {
  const s = await requireEditor();
  const id = str(fd, "id");
  const monitors = await refs.monitors(s.orgId).where("componentId", "==", id).get();
  const batch = firestore().batch();
  monitors.docs.forEach((m) => batch.delete(m.ref));
  const compRef = refs.components(s.orgId, s.pageId).doc(id);
  const name = (await compRef.get()).data()?.name;
  batch.delete(compRef);
  await batch.commit();
  const mirrors = await deleteExternalSourcesForComponent(s.orgId, id);
  await audit(s, "component.deleted", { type: "component", id, name }, monitors.size || mirrors ? { uptimeChecksDeleted: monitors.size, thirdPartyMirrorsDeleted: mirrors } : null);
  await done(s.orgId, s.pageId);
}

export async function deleteGroup(fd: FormData) {
  const s = await requireEditor();
  const id = str(fd, "id");
  const comps = await refs.components(s.orgId, s.pageId).where("groupId", "==", id).get();
  const batch = firestore().batch();
  comps.docs.forEach((c) => batch.update(c.ref, { groupId: null }));
  const groupRef = refs.groups(s.orgId, s.pageId).doc(id);
  const name = (await groupRef.get()).data()?.name;
  batch.delete(groupRef);
  await batch.commit();
  await audit(s, "group.deleted", { type: "group", id, name });
  await done(s.orgId, s.pageId);
}

/** Swap a component (or group) with its neighbour. */
export async function move(fd: FormData) {
  const s = await requireEditor();
  const kind = str(fd, "kind") === "group" ? "groups" : "components";
  const id = str(fd, "id");
  const dir = str(fd, "dir") === "up" ? -1 : 1;
  const col = refs[kind](s.orgId, s.pageId);
  const docs = (await col.orderBy("order").get()).docs;
  const i = docs.findIndex((d) => d.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= docs.length) return;
  const batch = firestore().batch();
  docs.forEach((d, k) => {
    const order = k === i ? j : k === j ? i : k;
    if (d.data().order !== order) batch.update(d.ref, { order });
  });
  await batch.commit();
  await done(s.orgId, s.pageId);
}
