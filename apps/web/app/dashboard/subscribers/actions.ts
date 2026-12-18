"use server";
import { revalidatePath } from "next/cache";
import { assertFeature, erasureTarget, normalizeMailingAddress, parseEmailList, type Subscriber } from "@systemvigil/core";
import { eraseSubscriber, getEntitlements, importSubscribers, logConsent, refs } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, bool, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function removeSubscriber(fd: FormData) {
  const s = await requireEditor();
  const ref = refs.subscribers(s.orgId, s.pageId).doc(str(fd, "id"));
  const sub = (await ref.get()).data() as Subscriber | undefined;
  const target = sub?.target;
  await ref.delete();
  if (sub) await logConsent(s.orgId, { at: Date.now(), action: "removed_by_team", channel: sub.channel, pageId: s.pageId, target: sub.target, by: s.email });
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
    const res = await importSubscribers(s.orgId, s.pageId, emails, { componentIds: list(fd, "componentIds"), groupIds: list(fd, "groupIds") }, skip, Date.now(), s.email);
    await audit(s, "subscriber.imported", null, { added: res.added, updated: res.updated, confirmationEmails: res.confirmationSent, invalid: invalid.length });
    revalidatePath("/dashboard", "layout");
    const skipped = invalid.length ? ` Skipped ${invalid.length} invalid: ${invalid.slice(0, 3).join(", ")}${invalid.length > 3 ? "…" : ""}` : "";
    return res.confirmationSent
      ? `Sent confirmation emails to ${res.added} address${res.added === 1 ? "" : "es"}.${skipped}`
      : `Imported ${res.added} new, updated ${res.updated}.${skipped}`;
  });
}

export async function saveMailingAddress(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const mailingAddress = normalizeMailingAddress(str(fd, "mailingAddress")) || null;
    await refs.org(s.orgId).update({ mailingAddress });
    await audit(s, "subscriber.mailing_address_changed", null, { address: mailingAddress ?? "removed" });
    revalidatePath("/dashboard/subscribers");
    return mailingAddress ? "Saved. It now appears at the bottom of every subscriber email." : "Removed the mailing address.";
  });
}

/** Right to erasure: remove an email address or phone number from every page and the send history. */
export async function eraseAction(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    assertFeature(await getEntitlements(s.orgId), "complianceTools", "Subscriber compliance tools");
    const { channel, target } = erasureTarget(str(fd, "target"));
    const res = await eraseSubscriber(s.orgId, channel, target, s.email);
    // The address itself stays out of the audit trail; the consent log keeps only a hash.
    await audit(s, "subscriber.erased", { type: "subscriber", name: channel === "email" ? "an email subscriber" : "a text subscriber" }, { subscriptions: res.subscriptions, sentEmails: res.history });
    revalidatePath("/dashboard/subscribers");
    return res.subscriptions || res.history
      ? `Erased ${res.subscriptions} subscription${res.subscriptions === 1 ? "" : "s"} and ${res.history} sent-email record${res.history === 1 ? "" : "s"}.`
      : "Nothing found for that address. The request is still logged.";
  });
}
