import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { IncidentUpdate, Maintenance, MaintenanceStatus } from "@systemvigil/core";
import { recomputeComponentStatuses } from "./incidents";
import { notify } from "./notify";
import { refs, withId } from "./refs";
import { rebuildSummary } from "./summary";

export interface CreateMaintenanceInput {
  title: string;
  description: string;
  componentIds: string[];
  scheduledStart: number;
  scheduledEnd: number;
  autoStartEnd: boolean;
  notify: boolean;
  createdBy?: string;
}

function fmt(ms: number) {
  return new Date(ms).toUTCString().replace(":00 GMT", " UTC");
}

export async function createMaintenance(orgId: string, pageId: string, input: CreateMaintenanceInput, now = Date.now()) {
  const ref = refs.maintenances(orgId, pageId).doc();
  const doc: Omit<Maintenance, "id"> = {
    title: input.title,
    description: input.description,
    status: "scheduled",
    componentIds: input.componentIds,
    scheduledStart: input.scheduledStart,
    scheduledEnd: input.scheduledEnd,
    autoStartEnd: input.autoStartEnd,
    createdAt: now,
    updatedAt: now,
    updates: [{ id: randomUUID(), status: "investigating", message: input.description || "Maintenance scheduled.", createdAt: now, createdBy: input.createdBy }],
  };
  await ref.set(doc);
  await rebuildSummary(orgId, pageId, now);
  if (input.notify) {
    await notify(orgId, pageId, {
      kind: "maintenance.scheduled",
      impact: "none",
      componentIds: input.componentIds,
      title: input.title,
      message: `${input.description}\n\nWindow: ${fmt(input.scheduledStart)} to ${fmt(input.scheduledEnd)}`.trim(),
      badge: "Scheduled",
      path: `/maintenance/${ref.id}`,
      refId: ref.id,
    }, now);
  }
  return ref.id;
}

const TRANSITIONS: Record<"start" | "complete" | "cancel", { from: MaintenanceStatus[]; to: MaintenanceStatus; message: string }> = {
  start: { from: ["scheduled"], to: "in_progress", message: "Scheduled maintenance is now in progress." },
  complete: { from: ["in_progress", "scheduled"], to: "completed", message: "Scheduled maintenance has been completed." },
  cancel: { from: ["scheduled", "in_progress"], to: "cancelled", message: "Scheduled maintenance has been cancelled." },
};

export async function transitionMaintenance(
  orgId: string,
  pageId: string,
  id: string,
  action: "start" | "complete" | "cancel",
  opts: { notify: boolean; message?: string; createdBy?: string },
  now = Date.now(),
) {
  const ref = refs.maintenances(orgId, pageId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Maintenance not found");
  const m = withId<Maintenance>(snap);
  const t = TRANSITIONS[action];
  if (!t.from.includes(m.status)) return false;
  const message = opts.message || t.message;
  const update: IncidentUpdate = {
    id: randomUUID(),
    status: action === "start" ? "monitoring" : "resolved",
    message,
    createdAt: now,
    createdBy: opts.createdBy,
  };
  await ref.update({ status: t.to, updatedAt: now, updates: FieldValue.arrayUnion(update) });
  await recomputeComponentStatuses(orgId, pageId, m.componentIds);
  await rebuildSummary(orgId, pageId, now);
  if (opts.notify && action !== "cancel") {
    await notify(orgId, pageId, {
      kind: action === "start" ? "maintenance.started" : "maintenance.completed",
      impact: "none",
      componentIds: m.componentIds,
      title: m.title,
      message,
      badge: action === "start" ? "In progress" : "Completed",
      path: `/maintenance/${id}`,
      refId: id,
    }, now);
  }
  return true;
}
