"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { incidentInputSchema, INCIDENT_IMPACTS, INCIDENT_STATUSES, COMPONENT_STATUSES, type ComponentStatus, type IncidentImpact, type IncidentStatus } from "@systemvigil/core";
import { addIncidentUpdate, createIncident, deleteIncident as removeIncident } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audienceFrom, audit, list, richFrom, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function newIncident(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let id = "";
  const res = await attempt(async () => {
    const s = await requireEditor();
    const { notify, audience } = audienceFrom(fd);
    const rich = richFrom(fd, "body", { required: "Write a message" });
    const input = incidentInputSchema.parse({
      title: str(fd, "title"),
      message: rich.text,
      status: str(fd, "status"),
      impact: str(fd, "impact"),
      componentIds: list(fd, "componentIds"),
      componentStatus: str(fd, "componentStatus"),
      notify,
      internal: fd.get("internal") === "on",
    });
    id = await createIncident(s.orgId, s.pageId, { ...input, locationIds: list(fd, "locationIds"), audience, body: rich.body, attachmentIds: rich.attachmentIds, createdBy: s.uid });
    await audit(s, "incident.created", { type: "incident", id, name: input.title }, { status: input.status, impact: input.impact, notified: input.notify, internal: !!input.internal });
  });
  if (res?.error) return res;
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/incidents/${id}`);
}

export async function postUpdate(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const status = str(fd, "status") as IncidentStatus;
    const impact = str(fd, "impact") as IncidentImpact;
    const componentStatus = str(fd, "componentStatus") as ComponentStatus;
    if (!INCIDENT_STATUSES.includes(status) || !INCIDENT_IMPACTS.includes(impact) || !COMPONENT_STATUSES.includes(componentStatus)) throw new Error("Invalid input");
    const rich = richFrom(fd, "body", { required: "Write an update message" });
    const { notify, audience } = audienceFrom(fd);
    await addIncidentUpdate(s.orgId, s.pageId, str(fd, "id"), {
      status, message: rich.text, body: rich.body, attachmentIds: rich.attachmentIds, impact, componentStatus, notify, audience, createdBy: s.uid,
    });
    await audit(s, status === "resolved" ? "incident.resolved" : "incident.update_posted", { type: "incident", id: str(fd, "id") }, { status, impact, notified: notify });
    revalidatePath("/dashboard", "layout");
    return status === "resolved" ? "Incident resolved" : "Update posted";
  });
}

export async function deleteIncident(fd: FormData) {
  const s = await requireEditor();
  await removeIncident(s.orgId, s.pageId, str(fd, "id"));
  await audit(s, "incident.deleted", { type: "incident", id: str(fd, "id") });
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/incidents");
}
