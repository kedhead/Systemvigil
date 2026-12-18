"use server";
import { normalizePhone, subscribeSchema } from "@systemvigil/core";
import { confirmSmsSubscription, confirmSubscription, requestSmsSubscription, requestSubscription, resolveSlug, unsubscribe } from "@systemvigil/db";
import { attempt, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function subscribe(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    if (str(fd, "website")) return "Check your inbox to confirm."; // honeypot
    const page = await resolveSlug(str(fd, "slug"));
    if (!page) throw new Error("Status page not found");
    const input = subscribeSchema.parse({ email: str(fd, "email"), componentIds: list(fd, "componentIds"), groupIds: list(fd, "groupIds") });
    await requestSubscription(page.orgId, page.pageId, input.email, input.componentIds, Date.now(), input.groupIds);
    return `Almost done. We sent a confirmation link to ${input.email}.`;
  });
}

export async function confirm(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const page = await resolveSlug(str(fd, "slug"));
    if (!page || !(await confirmSubscription(page.orgId, page.pageId, str(fd, "id"), str(fd, "t")))) {
      throw new Error("This link is invalid or has expired. Try subscribing again.");
    }
    return "You're subscribed. We'll email you when something changes.";
  });
}

export async function leave(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const page = await resolveSlug(str(fd, "slug"));
    if (!page || !(await unsubscribe(page.orgId, page.pageId, str(fd, "id"), str(fd, "t")))) {
      throw new Error("You're already unsubscribed, or this link is invalid.");
    }
    return "You've been unsubscribed. Sorry to see you go.";
  });
}

export type SmsStep = { error?: string; ok?: string; pendingId?: string; phone?: string; done?: boolean } | null;

/** Text alerts, step 1: text a 6-digit code to the number. */
export async function subscribeSms(_: SmsStep, fd: FormData): Promise<SmsStep> {
  try {
    if (str(fd, "website")) return { ok: "Check your phone for a code." }; // honeypot
    const page = await resolveSlug(str(fd, "slug"));
    if (!page) throw new Error("Status page not found");
    if (!fd.get("consent")) throw new Error("Tick the box to agree to receive texts");
    const phone = normalizePhone(str(fd, "phone"));
    const pendingId = await requestSmsSubscription(page.orgId, page.pageId, phone, list(fd, "componentIds"), list(fd, "groupIds"));
    return { pendingId, phone, ok: "We texted you a 6-digit code." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

/** Text alerts, step 2: check the code. */
export async function confirmSms(prev: SmsStep, fd: FormData): Promise<SmsStep> {
  const page = await resolveSlug(str(fd, "slug"));
  const id = str(fd, "pendingId");
  const ok = !!page && /^\d{6}$/.test(str(fd, "code")) && (await confirmSmsSubscription(page.orgId, page.pageId, id, str(fd, "code")));
  if (!ok) return { ...prev, pendingId: id, error: "That code didn't work. Check it, or start over for a new one." , ok: undefined };
  return { done: true, ok: "You're subscribed. We'll text you when something changes. Reply STOP any time to opt out." };
}
