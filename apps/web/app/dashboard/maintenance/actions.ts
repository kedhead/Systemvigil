"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { maintenanceInputSchema } from "@systemvigil/core";
import { createMaintenance, transitionMaintenance } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audienceFrom, bool, list, num, richFrom, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function newMaintenance(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let id = "";
  const res = await attempt(async () => {
    const s = await requireEditor();
    const { notify, audience } = audienceFrom(fd);
    const rich = richFrom(fd, "body");
    const input = maintenanceInputSchema.parse({
      title: str(fd, "title"),
      description: rich.text,
      componentIds: list(fd, "componentIds"),
      scheduledStart: num(fd, "scheduledStart"),
      scheduledEnd: num(fd, "scheduledEnd"),
      autoStartEnd: bool(fd, "autoStartEnd"),
      notify,
      internal: bool(fd, "internal"),
    });
    id = await createMaintenance(s.orgId, s.pageId, { ...input, audience, body: rich.body, attachmentIds: rich.attachmentIds, createdBy: s.uid });
  });
  if (res?.error) return res;
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/maintenance/${id}`);
}

export async function transition(fd: FormData) {
  const s = await requireEditor();
  const action = str(fd, "action") as "start" | "complete" | "cancel";
  if (!["start", "complete", "cancel"].includes(action)) throw new Error("Bad action");
  await transitionMaintenance(s.orgId, s.pageId, str(fd, "id"), action, { notify: true, createdBy: s.uid });
  revalidatePath("/dashboard", "layout");
}
