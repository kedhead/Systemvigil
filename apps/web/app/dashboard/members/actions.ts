"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { inviteInputSchema, ROLES, type Role } from "@systemvigil/core";
import { changeMemberRole, createInvite, removeMember, revokeInvite } from "@systemvigil/db";
import { requireEditor, requireSession } from "@/lib/session";
import { attempt, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function invite(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const input = inviteInputSchema.parse({ email: str(fd, "email"), role: str(fd, "role") || "member" });
    const res = await createInvite(s.orgId, s, input);
    revalidatePath("/dashboard", "layout");
    return res.resent ? `Sent a fresh invitation to ${input.email}.` : `Invitation sent to ${input.email}.`;
  });
}

export async function resendInvite(fd: FormData) {
  const s = await requireEditor();
  const input = inviteInputSchema.parse({ email: str(fd, "email"), role: str(fd, "role") });
  await createInvite(s.orgId, s, input);
  revalidatePath("/dashboard/members");
}

export async function cancelInvite(fd: FormData) {
  const s = await requireEditor();
  await revokeInvite(s.orgId, str(fd, "id"));
  revalidatePath("/dashboard", "layout");
}

export async function setRole(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const role = str(fd, "role") as Role;
    if (!ROLES.includes(role)) throw new Error("Pick a role");
    await changeMemberRole(s.orgId, s, str(fd, "uid"), role);
    revalidatePath("/dashboard/members");
    return "Role updated.";
  });
}

export async function remove(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const s = await requireSession();
  const uid = str(fd, "uid");
  const res = await attempt(async () => {
    await removeMember(s.orgId, s, uid);
    revalidatePath("/dashboard", "layout");
  });
  if (res?.error) return res;
  if (uid === s.uid) redirect("/onboarding");
  return { ok: "Removed." };
}
