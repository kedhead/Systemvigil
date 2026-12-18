"use server";
import { clientIp, normalizePhone, subscribeSchema } from "@systemvigil/core";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  GATE_HEADER,
  VIEWER_MAX_AGE_S,
  confirmSmsSubscription,
  confirmSubscription,
  gateHeaderOk,
  privateGate,
  redeemViewerLink,
  requestSmsSubscription,
  requestSubscription,
  requestViewerLink,
  resolveSlug,
  signViewer,
  unsubscribe,
  viewerCookieName,
  viewerFromSso,
} from "@systemvigil/db";
import { attempt, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

/** Where a sign-up came from, kept as consent evidence. */
async function requestMeta() {
  const h = await headers();
  return { ip: clientIp(h.get("x-forwarded-for"), h.get("x-real-ip")), userAgent: h.get("user-agent") };
}

/** The page for a subscribe form. Private pages only accept sign-ups from viewers the proxy let in. */
async function pageForForm(slug: string) {
  const page = await resolveSlug(slug.toLowerCase());
  if (!page) throw new Error("Status page not found");
  const gate = await privateGate(slug.toLowerCase());
  if (gate && !(await gateHeaderOk(gate.pageId, (await headers()).get(GATE_HEADER)))) throw new Error("Sign in to this status page first");
  return page;
}

export async function subscribe(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    if (str(fd, "website")) return "Check your inbox to confirm."; // honeypot
    const page = await pageForForm(str(fd, "slug"));
    const input = subscribeSchema.parse({ email: str(fd, "email"), componentIds: list(fd, "componentIds"), groupIds: list(fd, "groupIds") });
    await requestSubscription(page.orgId, page.pageId, input.email, input.componentIds, Date.now(), input.groupIds, await requestMeta());
    return `Almost done. We sent a confirmation link to ${input.email}.`;
  });
}

export async function confirm(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const page = await resolveSlug(str(fd, "slug"));
    if (!page || !(await confirmSubscription(page.orgId, page.pageId, str(fd, "id"), str(fd, "t"), Date.now(), (await requestMeta()).ip))) {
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
    const page = await pageForForm(str(fd, "slug"));
    if (!fd.get("consent")) throw new Error("Tick the box to agree to receive texts");
    const phone = normalizePhone(str(fd, "phone"));
    const pendingId = await requestSmsSubscription(page.orgId, page.pageId, phone, list(fd, "componentIds"), list(fd, "groupIds"), Date.now(), await requestMeta());
    return { pendingId, phone, ok: "We texted you a 6-digit code." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

/** Text alerts, step 2: check the code. */
export async function confirmSms(prev: SmsStep, fd: FormData): Promise<SmsStep> {
  const page = await resolveSlug(str(fd, "slug"));
  const id = str(fd, "pendingId");
  const ok = !!page && /^\d{6}$/.test(str(fd, "code")) && (await confirmSmsSubscription(page.orgId, page.pageId, id, str(fd, "code"), Date.now(), (await requestMeta()).ip));
  if (!ok) return { ...prev, pendingId: id, error: "That code didn't work. Check it, or start over for a new one." , ok: undefined };
  return { done: true, ok: "You're subscribed. We'll text you when something changes. Reply STOP any time to opt out." };
}

/** Private page: email a sign-in link (silently does nothing for addresses without access). */
export async function requestAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const email = str(fd, "email");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter your email address");
    await requestViewerLink(str(fd, "slug").toLowerCase(), email);
    return `If ${email} can view this page, a sign-in link is on its way. It works for 15 minutes.`;
  });
}

/** Private page: use the emailed link (a button press, so mail scanners can't use it up). */
export async function redeemAccess(_: ActionResult, fd: FormData): Promise<ActionResult> {
  const slug = str(fd, "slug").toLowerCase();
  const res = await redeemViewerLink(slug, str(fd, "t"));
  if (!res) return { error: "This link has expired or was already used. Ask for a new one." };
  return startViewer(slug, res);
}

/** Private page: signed in with the org's SSO. */
export async function ssoAccess(slug: string, idToken: string): Promise<ActionResult> {
  const s = String(slug).toLowerCase();
  const res = await viewerFromSso(s, String(idToken));
  if (!res) return { error: "Your account doesn't have access to this page." };
  return startViewer(s, res);
}

async function startViewer(slug: string, res: { pageId: string; email: string }): Promise<ActionResult> {
  const secure = (await headers()).get("x-forwarded-proto") === "https" || process.env.NODE_ENV === "production";
  (await cookies()).set(viewerCookieName(res.pageId), await signViewer(res.pageId, res.email), {
    httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: VIEWER_MAX_AGE_S,
  });
  redirect(`/s/${slug}`);
}
