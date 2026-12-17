"use server";
import { revalidatePath } from "next/cache";
import { INCIDENT_IMPACTS, INCIDENT_STATUSES, TEMPLATE_KINDS, type IncidentImpact, type IncidentStatus, type TemplateKind } from "@systemvigil/core";
import { deleteTemplate, saveTemplate } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, richFrom, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function saveTpl(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const rawKind = str(fd, "kind") as TemplateKind;
    const kind: TemplateKind = TEMPLATE_KINDS.includes(rawKind) ? rawKind : "incident";
    const forIncident = kind !== "maintenance";
    const name = str(fd, "name");
    if (!name || name.length > 60) throw new Error("Give the template a name (up to 60 characters)");
    const title = str(fd, "title").slice(0, 140);
    const rich = richFrom(fd, "body", { required: "Write the template text" });
    const status = str(fd, "status") as IncidentStatus;
    const impact = str(fd, "impact") as IncidentImpact;
    const id = str(fd, "id") || undefined;
    await saveTemplate(s.orgId, {
      kind, name, title, body: rich.body!,
      ...(forIncident && INCIDENT_STATUSES.includes(status) ? { status } : {}),
      ...(forIncident && INCIDENT_IMPACTS.includes(impact) ? { impact } : {}),
    }, id);
    await audit(s, id ? "template.edited" : "template.created", { type: "template", id, name }, { kind });
    revalidatePath("/dashboard", "layout");
    return id ? "Template saved" : `Added ${name}`;
  });
}

export async function removeTpl(fd: FormData) {
  const s = await requireEditor();
  await deleteTemplate(s.orgId, str(fd, "id"));
  await audit(s, "template.deleted", { type: "template", id: str(fd, "id") });
  revalidatePath("/dashboard", "layout");
}
