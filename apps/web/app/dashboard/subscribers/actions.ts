"use server";
import { revalidatePath } from "next/cache";
import { parseEmailList } from "@systemvigil/core";
import { importSubscribers, refs } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, bool, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function removeSubscriber(fd: FormData) {
  const s = await requireEditor();
  const ref = refs.subscribers(s.orgId, s.pageId).doc(str(fd, "id"));
  const target = (await ref.get()).data()?.target;
  await ref.delete();
  await audit(s, "subscriber.removed", { type: "subscriber", id: ref.id, name: target });
  revalidatePath("/dashboard/subscribers");
}

const MAX_IMPORT = 2000;
const MAX_WITH_CONFIRMATION = 200;

export async function importList(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    let raw = str(fd, "emails");
    const file = fd.get("file");
    if (file instanceof File && file.size > 0) {
      if (file.size > 2_000_000) throw new Error("That file is over 2 MB");
      raw += "\n" + (await file.text());
    }
    const { emails, invalid } = parseEmailList(raw);
    if (!emails.length) throw new Error("No email addresses found");
    const skip = bool(fd, "skipConfirmation");
    const cap = skip ? MAX_IMPORT : MAX_WITH_CONFIRMATION;
    if (emails.length > cap) throw new Error(`Import up to ${cap} addresses at a time${skip ? "" : " when sending confirmation emails"}`);
    const res = await importSubscribers(s.orgId, s.pageId, emails, { componentIds: list(fd, "componentIds"), groupIds: list(fd, "groupIds") }, skip);
    await audit(s, "subscriber.imported", null, { added: res.added, updated: res.updated, confirmationEmails: res.confirmationSent, invalid: invalid.length });
    revalidatePath("/dashboard", "layout");
    const skipped = invalid.length ? ` Skipped ${invalid.length} invalid: ${invalid.slice(0, 3).join(", ")}${invalid.length > 3 ? "…" : ""}` : "";
    return res.confirmationSent
      ? `Sent confirmation emails to ${res.added} address${res.added === 1 ? "" : "es"}.${skipped}`
      : `Imported ${res.added} new, updated ${res.updated}.${skipped}`;
  });
}
