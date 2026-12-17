"use server";
import { redirect } from "next/navigation";
import { acceptInvite } from "@systemvigil/db";
import { getAuthUser } from "@/lib/session";
import { attempt, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function accept(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await getAuthUser();
  if (!user) redirect("/login");
  const res = await attempt(async () => {
    await acceptInvite(str(fd, "id"), str(fd, "t"), user);
  });
  if (res?.error) return res;
  redirect("/dashboard");
}
