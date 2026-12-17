import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import type { Audience, IncidentUpdate, Maintenance, MaintenanceStatus, RichDoc } from "@systemvigil/core";
import { claimAttachments } from "./attachments";
import { recomputeComponentStatuses, recordAudience } from "./incidents";
import { audienceRecord, DEFAULT_AUDIENCE, notify } from "./notify";
import { refs, withId } from "./refs";
import { rebuildSummary } from "./summary";

export interface CreateMaintenanceInput {
  title: string;
  description: string;
  componentIds: string[];
  /** Only these locations of the components. Empty = all. */
  locationIds?: string[];
  scheduledStart: number;
  scheduledEnd: number;
  autoStartEnd: boolean;
  notify: boolean;
  audience?: Audience;
  internal?: boolean;
  /** Rich text for the details; `description` must be its plain-text version. */
  body?: RichDoc | null;
  attachmentIds?: string[];
  createdBy?: string;
}

function fmt(ms: number) {
  return new Date(ms).toUTCString().replace(":00 GMT", " UTC");
}

export async function createMaintenance(orgId: string, pageId: string, input: CreateMaintenanceInput, now = Date.now()) {
  const ref = refs.maintenances(orgId, pageId).doc();
  const internal = !!input.internal;
  const attachments = await claimAttachments(orgId, input.attachmentIds ?? [], { kind: "maintenance", id: ref.id, internal });
  const first: IncidentUpdate = {
    id: randomUUID(), status: "investigating", message: input.description || "Maintenance scheduled.", createdAt: now, createdBy: input.createdBy,
    ...(input.body ? { body: input.body } : {}), ...(attachments.length ? { attachments } : {}),
  };
  const doc: Omit<Maintenance, "id"> = {
    title: input.title,
    description: input.description,
    status: "scheduled",
    componentIds: input.componentIds,
    locationIds: input.locationIds ?? [],
    scheduledStart: input.scheduledStart,
    scheduledEnd: input.scheduledEnd,
    autoStartEnd: input.autoStartEnd,
    internal,
    audience: input.notify ? (input.audience ?? DEFAULT_AUDIENCE) : null,
    createdAt: now,
    updatedAt: now,
    updates: [first],
  };
  await ref.set(doc);
  await rebuildSummary(orgId, pageId, now);
  if (input.notify) {
    const result = await notify(orgId, pageId, {
      kind: "maintenance.scheduled",
      impact: "none",
      componentIds: input.componentIds,
      locationIds: input.locationIds,
      title: input.title,
      message: input.description,
      body: input.body,
      attachments,
      footnote: `Window: ${fmt(input.scheduledStart)} to ${fmt(input.scheduledEnd)}`,
      window: { start: input.scheduledStart, end: input.scheduledEnd },
      badge: "Scheduled",
      path: `/maintenance/${ref.id}`,
      refId: ref.id,
      audience: input.audience ?? DEFAULT_AUDIENCE,
      internal,
      dashboardPath: `/dashboard/maintenance/${ref.id}`,
    }, now);
    await recordAudience(ref, first.id, audienceRecord(result));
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
  opts: { notify: boolean; message?: string; createdBy?: string; audience?: Audience },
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
  // Start and end follow the audience chosen when the maintenance was scheduled.
  const audience = opts.audience ?? (m.audience === undefined ? DEFAULT_AUDIENCE : m.audience);
  if (opts.notify && audience && action !== "cancel") {
    const result = await notify(orgId, pageId, {
      kind: action === "start" ? "maintenance.started" : "maintenance.completed",
      impact: "none",
      componentIds: m.componentIds,
      locationIds: m.locationIds,
      title: m.title,
      message,
      badge: action === "start" ? "In progress" : "Completed",
      window: { start: m.scheduledStart, end: m.scheduledEnd },
      path: `/maintenance/${id}`,
      refId: id,
      audience,
      internal: !!m.internal,
      dashboardPath: `/dashboard/maintenance/${id}`,
    }, now);
    await recordAudience(ref, update.id, audienceRecord(result));
  }
  return true;
}
