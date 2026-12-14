"use server";
import { redirect } from "next/navigation";
import { slugSchema } from "@systemvigil/core";
import { createOrgForUser, getUserContext } from "@systemvigil/db";
import { getAuthUser } from "@/lib/session";
import { attempt, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function onboard(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const user = await getAuthUser();
  if (!user) redirect("/login");
  const res = await attempt(async () => {
    if (await getUserContext(user.uid)) return;
    const orgName = str(fd, "orgName");
    const pageName = str(fd, "pageName") || orgName;
    if (!orgName) throw new Error("Enter your company or team name");
    const slug = slugSchema.parse(str(fd, "slug").toLowerCase());
    await createOrgForUser(user.uid, user.email, { orgName, pageName, slug });
  });
  if (res?.error) return res;
  redirect("/dashboard");
}
