"use server";
import { subscribeSchema } from "@systemvigil/core";
import { confirmSubscription, requestSubscription, resolveSlug, unsubscribe } from "@systemvigil/db";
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
