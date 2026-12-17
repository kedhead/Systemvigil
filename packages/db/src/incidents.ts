import { randomUUID } from "node:crypto";
import { FieldValue, type DocumentReference } from "firebase-admin/firestore";
import {
  affectsComponent,
  applyStatus,
  derivedStatus,
  type Audience,
  type Component,
  type AudienceRecord,
  type ComponentStatus,
  type Incident,
  type IncidentImpact,
  type IncidentStatus,
  type IncidentUpdate,
  type Maintenance,
  type RichDoc,
} from "@systemvigil/core";
import { claimAttachments } from "./attachments";
import { firestore } from "./admin";
import { audienceRecord, DEFAULT_AUDIENCE, notify } from "./notify";
import { refs, withId } from "./refs";
import { rebuildSummary } from "./summary";

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  investigating: "Investigating",
  identified: "Identified",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

/**
 * Set each component to the worst status implied by open incidents and
 * in-progress maintenance, or operational if nothing touches it.
 */
export async function recomputeComponentStatuses(orgId: string, pageId: string, componentIds: string[]) {
  if (componentIds.length === 0) return;
  const [inc, maint] = await Promise.all([
    refs.incidents(orgId, pageId).where("status", "!=", "resolved").get(),
    refs.maintenances(orgId, pageId).where("status", "==", "in_progress").get(),
  ]);
  // Internal-only items never change what the public sees.
  const incidents = inc.docs.map((d) => withId<Incident>(d)).filter((i) => !i.internal);
  const maints = maint.docs.map((d) => withId<Maintenance>(d)).filter((m) => !m.internal);
  const snaps = await Promise.all([...new Set(componentIds)].map((cid) => refs.components(orgId, pageId).doc(cid).get()));
  const batch = firestore().batch();
  for (const snap of snaps) {
    if (!snap.exists) continue;
    batch.update(snap.ref, derivedStatus(snap.id, snap.data() as Component, incidents, maints));
  }
  await batch.commit();
}

/** After sending, record who was actually told on the stored update. */
export async function recordAudience(ref: DocumentReference, updateId: string, record: AudienceRecord) {
  await firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const updates = (snap.data()?.updates ?? []) as IncidentUpdate[];
    tx.update(ref, { updates: updates.map((u) => (u.id === updateId ? { ...u, audience: record } : u)) });
  });
}

/** Set a status on components, at the given locations only when there are any. */
export async function setComponentStatus(orgId: string, pageId: string, componentIds: string[], status: ComponentStatus, locationIds?: string[]) {
  if (componentIds.length === 0) return;
  const snaps = await Promise.all([...new Set(componentIds)].map((cid) => refs.components(orgId, pageId).doc(cid).get()));
  const batch = firestore().batch();
  for (const snap of snaps) {
    if (!snap.exists) continue;
    const c = snap.data() as Component;
    if (!affectsComponent(c, locationIds)) continue;
    batch.update(snap.ref, applyStatus(c, status, locationIds));
  }
  await batch.commit();
}

export interface CreateIncidentInput {
  title: string;
  message: string;
  status: IncidentStatus;
  impact: IncidentImpact;
  componentIds: string[];
  componentStatus: ComponentStatus;
  /** Only these locations of the components. Empty = all. */
  locationIds?: string[];
  notify: boolean;
  audience?: Audience;
  internal?: boolean;
  /** Rich text; `message` must be its plain-text version. */
  body?: RichDoc | null;
  attachmentIds?: string[];
  createdBy?: string;
  autoCreatedByMonitorId?: string | null;
}

export async function createIncident(orgId: string, pageId: string, input: CreateIncidentInput, now = Date.now()) {
  const ref = refs.incidents(orgId, pageId).doc();
  const internal = !!input.internal;
  const attachments = await claimAttachments(orgId, input.attachmentIds ?? [], { kind: "incident", id: ref.id, internal });
  const update: IncidentUpdate = {
    id: randomUUID(), status: input.status, message: input.message, createdAt: now, createdBy: input.createdBy,
    ...(input.body ? { body: input.body } : {}), ...(attachments.length ? { attachments } : {}),
  };
  const resolved = input.status === "resolved";
  const incident: Omit<Incident, "id"> = {
    title: input.title,
    status: input.status,
    impact: input.impact,
    componentIds: input.componentIds,
    componentStatus: input.componentStatus,
    locationIds: input.locationIds ?? [],
    autoCreatedByMonitorId: input.autoCreatedByMonitorId ?? null,
    internal,
    createdAt: now,
    updatedAt: now,
    resolvedAt: resolved ? now : null,
    updates: [update],
  };
  await ref.set(incident);
  if (resolved || internal) await recomputeComponentStatuses(orgId, pageId, input.componentIds);
  else await setComponentStatus(orgId, pageId, input.componentIds, input.componentStatus, input.locationIds);
  await rebuildSummary(orgId, pageId, now);
  if (input.notify) {
    const result = await notify(orgId, pageId, {
      kind: resolved ? "incident.resolved" : "incident.created",
      impact: input.impact,
      componentIds: input.componentIds,
      locationIds: input.locationIds,
      title: input.title,
      message: input.message,
      body: input.body,
      attachments,
      badge: INCIDENT_STATUS_LABEL[input.status],
      path: `/incidents/${ref.id}`,
      refId: ref.id,
      audience: input.audience ?? DEFAULT_AUDIENCE,
      internal,
      dashboardPath: `/dashboard/incidents/${ref.id}`,
    }, now);
    await recordAudience(ref, update.id, audienceRecord(result));
  }
  return ref.id;
}

export interface IncidentUpdateInput {
  status: IncidentStatus;
  message: string;
  impact?: IncidentImpact;
  componentStatus?: ComponentStatus;
  notify: boolean;
  audience?: Audience;
  body?: RichDoc | null;
  attachmentIds?: string[];
  createdBy?: string;
}

export async function addIncidentUpdate(orgId: string, pageId: string, incidentId: string, input: IncidentUpdateInput, now = Date.now()) {
  const ref = refs.incidents(orgId, pageId).doc(incidentId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Incident not found");
  const incident = withId<Incident>(snap);
  const attachments = await claimAttachments(orgId, input.attachmentIds ?? [], { kind: "incident", id: incidentId, internal: !!incident.internal });
  const update: IncidentUpdate = {
    id: randomUUID(), status: input.status, message: input.message, createdAt: now, createdBy: input.createdBy,
    ...(input.body ? { body: input.body } : {}), ...(attachments.length ? { attachments } : {}),
  };
  const resolved = input.status === "resolved";
  const impact = input.impact ?? incident.impact;
  const componentStatus = input.componentStatus ?? incident.componentStatus;
  await ref.update({
    status: input.status,
    impact,
    componentStatus,
    updatedAt: now,
    resolvedAt: resolved ? now : null,
    updates: FieldValue.arrayUnion(update),
  });
  if (resolved || incident.internal) await recomputeComponentStatuses(orgId, pageId, incident.componentIds);
  else await setComponentStatus(orgId, pageId, incident.componentIds, componentStatus, incident.locationIds);
  await rebuildSummary(orgId, pageId, now);
  if (input.notify) {
    const result = await notify(orgId, pageId, {
      kind: resolved ? "incident.resolved" : "incident.updated",
      impact,
      componentIds: incident.componentIds,
      locationIds: incident.locationIds,
      title: incident.title,
      message: input.message,
      body: input.body,
      attachments,
      badge: INCIDENT_STATUS_LABEL[input.status],
      path: `/incidents/${incidentId}`,
      refId: incidentId,
      audience: input.audience ?? DEFAULT_AUDIENCE,
      internal: !!incident.internal,
      dashboardPath: `/dashboard/incidents/${incidentId}`,
    }, now);
    await recordAudience(ref, update.id, audienceRecord(result));
  }
}

export async function deleteIncident(orgId: string, pageId: string, incidentId: string) {
  const ref = refs.incidents(orgId, pageId).doc(incidentId);
  const snap = await ref.get();
  if (!snap.exists) return;
  const incident = withId<Incident>(snap);
  await ref.delete();
  await recomputeComponentStatuses(orgId, pageId, incident.componentIds);
  await rebuildSummary(orgId, pageId);
}
