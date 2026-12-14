"use server";
import { revalidatePath } from "next/cache";
import { refs } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { str } from "@/lib/actions-util";

export async function removeSubscriber(fd: FormData) {
  const s = await requireEditor();
  await refs.subscribers(s.orgId, s.pageId).doc(str(fd, "id")).delete();
  revalidatePath("/dashboard/subscribers");
}
