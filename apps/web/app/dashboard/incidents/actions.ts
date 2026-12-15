"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { incidentInputSchema, INCIDENT_IMPACTS, INCIDENT_STATUSES, COMPONENT_STATUSES, type ComponentStatus, type IncidentImpact, type IncidentStatus } from "@systemvigil/core";
import { addIncidentUpdate, createIncident, deleteIncident as removeIncident } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, bool, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function newIncident(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let id = "";
  const res = await attempt(async () => {
    const s = await requireEditor();
    const input = incidentInputSchema.parse({
      title: str(fd, "title"),
      message: str(fd, "message"),
      status: str(fd, "status"),
      impact: str(fd, "impact"),
      componentIds: list(fd, "componentIds"),
      componentStatus: str(fd, "componentStatus"),
      notify: bool(fd, "notify"),
    });
    id = await createIncident(s.orgId, s.pageId, { ...input, createdBy: s.uid });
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
    const message = str(fd, "message");
    if (!INCIDENT_STATUSES.includes(status) || !INCIDENT_IMPACTS.includes(impact) || !COMPONENT_STATUSES.includes(componentStatus)) throw new Error("Invalid input");
    if (!message) throw new Error("Write an update message");
    await addIncidentUpdate(s.orgId, s.pageId, str(fd, "id"), { status, message, impact, componentStatus, notify: bool(fd, "notify"), createdBy: s.uid });
    revalidatePath("/dashboard", "layout");
    return status === "resolved" ? "Incident resolved" : "Update posted";
  });
}

export async function deleteIncident(fd: FormData) {
  const s = await requireEditor();
  await removeIncident(s.orgId, s.pageId, str(fd, "id"));
  revalidatePath("/dashboard", "layout");
  redirect("/dashboard/incidents");
}
