import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import {
  STATUS_SEVERITY,
  type ComponentStatus,
  type Incident,
  type IncidentImpact,
  type IncidentStatus,
  type IncidentUpdate,
  type Maintenance,
} from "@systemvigil/core";
import { firestore } from "./admin";
import { notify } from "./notify";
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
  const incidents = inc.docs.map((d) => withId<Incident>(d));
  const maints = maint.docs.map((d) => withId<Maintenance>(d));
  const batch = firestore().batch();
  for (const cid of componentIds) {
    let status: ComponentStatus = "operational";
    if (maints.some((m) => m.componentIds.includes(cid))) status = "maintenance";
    for (const i of incidents) {
      if (i.componentIds.includes(cid) && STATUS_SEVERITY[i.componentStatus] > STATUS_SEVERITY[status]) status = i.componentStatus;
    }
    batch.update(refs.components(orgId, pageId).doc(cid), { status });
  }
  await batch.commit();
}

async function setComponentStatus(orgId: string, pageId: string, componentIds: string[], status: ComponentStatus) {
  if (componentIds.length === 0) return;
  const batch = firestore().batch();
  for (const cid of componentIds) batch.update(refs.components(orgId, pageId).doc(cid), { status });
  await batch.commit();
}

export interface CreateIncidentInput {
  title: string;
  message: string;
  status: IncidentStatus;
  impact: IncidentImpact;
  componentIds: string[];
  componentStatus: ComponentStatus;
  notify: boolean;
  createdBy?: string;
  autoCreatedByMonitorId?: string | null;
}

export async function createIncident(orgId: string, pageId: string, input: CreateIncidentInput, now = Date.now()) {
  const ref = refs.incidents(orgId, pageId).doc();
  const update: IncidentUpdate = { id: randomUUID(), status: input.status, message: input.message, createdAt: now, createdBy: input.createdBy };
  const resolved = input.status === "resolved";
  const incident: Omit<Incident, "id"> = {
    title: input.title,
    status: input.status,
    impact: input.impact,
    componentIds: input.componentIds,
    componentStatus: input.componentStatus,
    autoCreatedByMonitorId: input.autoCreatedByMonitorId ?? null,
    createdAt: now,
    updatedAt: now,
    resolvedAt: resolved ? now : null,
    updates: [update],
  };
  await ref.set(incident);
  if (resolved) await recomputeComponentStatuses(orgId, pageId, input.componentIds);
  else await setComponentStatus(orgId, pageId, input.componentIds, input.componentStatus);
  await rebuildSummary(orgId, pageId, now);
  if (input.notify) {
    await notify(orgId, pageId, {
      kind: resolved ? "incident.resolved" : "incident.created",
      impact: input.impact,
      componentIds: input.componentIds,
      title: input.title,
      message: input.message,
      badge: INCIDENT_STATUS_LABEL[input.status],
      path: `/incidents/${ref.id}`,
      refId: ref.id,
    }, now);
  }
  return ref.id;
}

export interface IncidentUpdateInput {
  status: IncidentStatus;
  message: string;
  impact?: IncidentImpact;
  componentStatus?: ComponentStatus;
  notify: boolean;
  createdBy?: string;
}

export async function addIncidentUpdate(orgId: string, pageId: string, incidentId: string, input: IncidentUpdateInput, now = Date.now()) {
  const ref = refs.incidents(orgId, pageId).doc(incidentId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Incident not found");
  const incident = withId<Incident>(snap);
  const update: IncidentUpdate = { id: randomUUID(), status: input.status, message: input.message, createdAt: now, createdBy: input.createdBy };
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
  if (resolved) await recomputeComponentStatuses(orgId, pageId, incident.componentIds);
  else await setComponentStatus(orgId, pageId, incident.componentIds, componentStatus);
  await rebuildSummary(orgId, pageId, now);
  if (input.notify) {
    await notify(orgId, pageId, {
      kind: resolved ? "incident.resolved" : "incident.updated",
      impact,
      componentIds: incident.componentIds,
      title: incident.title,
      message: input.message,
      badge: INCIDENT_STATUS_LABEL[input.status],
      path: `/incidents/${incidentId}`,
      refId: incidentId,
    }, now);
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
