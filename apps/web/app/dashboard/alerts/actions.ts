"use server";
import { revalidatePath } from "next/cache";
import { alertRuleInputSchema } from "@systemvigil/core";
import { refs, removeDevice, setDeviceEnabled, setTeamPush } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { attempt, bool, list, num, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

function parse(fd: FormData) {
  return alertRuleInputSchema.parse({
    name: str(fd, "name"),
    componentIds: list(fd, "componentIds"),
    impacts: list(fd, "impacts"),
    events: list(fd, "events"),
    channels: list(fd, "channels"),
    quietHours: { enabled: bool(fd, "quietEnabled"), startHour: num(fd, "quietStart"), endHour: num(fd, "quietEnd"), tz: str(fd, "tz") || "UTC" },
    criticalBypassesQuietHours: bool(fd, "criticalBypass"),
    enabled: true,
  });
}

/** Alert rules are personal: any member can manage their own. */
export async function saveRule(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireSession();
    const input = parse(fd);
    const id = str(fd, "id");
    if (id) {
      const ref = refs.alertRules(s.uid).doc(id);
      const snap = await ref.get();
      if (!snap.exists || snap.data()!.orgId !== s.orgId) throw new Error("Rule not found");
      await ref.update({ ...input, enabled: snap.data()!.enabled });
    } else {
      await refs.alertRules(s.uid).add({ ...input, uid: s.uid, orgId: s.orgId, createdAt: Date.now() });
    }
    revalidatePath("/dashboard/alerts");
    return id ? "Rule saved" : "Rule added";
  });
}

export async function toggleRule(fd: FormData) {
  const s = await requireSession();
  await refs.alertRules(s.uid).doc(str(fd, "id")).update({ enabled: str(fd, "enabled") === "true" });
  revalidatePath("/dashboard/alerts");
}

export async function deleteRule(fd: FormData) {
  const s = await requireSession();
  await refs.alertRules(s.uid).doc(str(fd, "id")).delete();
  revalidatePath("/dashboard/alerts");
}

/** Team alerts as push on my phones (personal rules pick their own channels). */
export async function toggleTeamPush(fd: FormData) {
  const s = await requireSession();
  await setTeamPush(s.orgId, s.uid, str(fd, "on") === "true");
  revalidatePath("/dashboard/alerts");
}

export async function pauseDevice(fd: FormData) {
  const s = await requireSession();
  await setDeviceEnabled(s.uid, str(fd, "id"), str(fd, "enabled") === "true");
  revalidatePath("/dashboard/alerts");
}

export async function forgetDevice(fd: FormData) {
  const s = await requireSession();
  await removeDevice(s.uid, str(fd, "id"));
  revalidatePath("/dashboard/alerts");
}
