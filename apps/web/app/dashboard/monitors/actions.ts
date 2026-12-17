"use server";
import { revalidatePath } from "next/cache";
import { assertCheckInterval, monitorInputSchema, type Monitor } from "@systemvigil/core";
import { enforceLimit, refs } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, bool, num, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function addMonitor(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const input = monitorInputSchema.parse({
      name: str(fd, "name"),
      componentId: str(fd, "componentId"),
      url: str(fd, "url"),
      method: str(fd, "method") || "GET",
      intervalSeconds: num(fd, "intervalSeconds"),
      timeoutMs: num(fd, "timeoutSeconds") * 1000,
      expectedStatusMin: num(fd, "expectedStatusMin") || 200,
      expectedStatusMax: num(fd, "expectedStatusMax") || 399,
      keyword: str(fd, "keyword") || undefined,
      failureThreshold: num(fd, "failureThreshold") || 2,
      recoveryThreshold: num(fd, "recoveryThreshold") || 2,
      autoIncident: bool(fd, "autoIncident"),
    });
    const plan = await enforceLimit(s.orgId, "monitors");
    assertCheckInterval(plan, input.intervalSeconds);
    const comp = await refs.components(s.orgId, s.pageId).doc(input.componentId).get();
    if (!comp.exists) throw new Error("Pick a component");
    const now = Date.now();
    const doc: Omit<Monitor, "id"> = {
      ...input,
      keyword: input.keyword ?? null,
      orgId: s.orgId,
      pageId: s.pageId,
      type: "http",
      enabled: true,
      state: "unknown",
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      lastCheckedAt: null,
      lastLatencyMs: null,
      lastError: null,
      openIncidentId: null,
      nextRunAt: now,
      createdAt: now,
    };
    await refs.monitors(s.orgId).add(doc);
    revalidatePath("/dashboard", "layout");
    return `Added check for ${input.url}. First result within a minute.`;
  });
}

export async function toggleMonitor(fd: FormData) {
  const s = await requireEditor();
  const ref = refs.monitors(s.orgId).doc(str(fd, "id"));
  const enabled = str(fd, "enabled") === "true";
  await ref.update({ enabled, nextRunAt: Date.now() });
  revalidatePath("/dashboard/monitors");
}

export async function checkNow(fd: FormData) {
  const s = await requireEditor();
  await refs.monitors(s.orgId).doc(str(fd, "id")).update({ nextRunAt: 0 });
  revalidatePath("/dashboard/monitors");
}

export async function deleteMonitor(fd: FormData) {
  const s = await requireEditor();
  await refs.monitors(s.orgId).doc(str(fd, "id")).delete();
  revalidatePath("/dashboard/monitors");
}
