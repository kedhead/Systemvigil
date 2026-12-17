"use server";
import { redirect } from "next/navigation";
import { BILLING_INTERVALS, PAID_PLANS, type BillingInterval, type PaidPlanId } from "@systemvigil/core";
import { createCheckout, createPortal } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { attempt, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

async function requireOwner() {
  const s = await requireSession();
  if (s.role !== "owner") throw new Error("Only owners can change the plan or billing.");
  return s;
}

export async function startCheckout(_: ActionResult, fd: FormData): Promise<ActionResult> {
  let url = "";
  const res = await attempt(async () => {
    const s = await requireOwner();
    const plan = str(fd, "plan") as PaidPlanId;
    const interval = str(fd, "interval") as BillingInterval;
    if (!PAID_PLANS.includes(plan) || !BILLING_INTERVALS.includes(interval)) throw new Error("Pick a plan");
    url = await createCheckout(s.orgId, s, plan, interval);
  });
  if (res?.error) return res;
  redirect(url);
}

export async function openPortal(_: ActionResult): Promise<ActionResult> {
  let url = "";
  const res = await attempt(async () => {
    const s = await requireOwner();
    url = await createPortal(s.orgId);
  });
  if (res?.error) return res;
  redirect(url);
}
