"use server";
import { revalidatePath } from "next/cache";
import { metricInputSchema } from "@systemvigil/core";
import { createMetric, deleteMetric, moveMetric, refs, setMetricVisible, updateMetric } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, bool, num, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

function parse(fd: FormData) {
  const source = str(fd, "source");
  return metricInputSchema.parse({
    name: str(fd, "name"),
    suffix: str(fd, "suffix"),
    decimals: num(fd, "decimals") || 0,
    source: source === "api" ? { type: "api" } : { type: "monitor", monitorId: source.replace(/^monitor:/, "") },
    visible: bool(fd, "visible"),
  });
}

function done() {
  revalidatePath("/dashboard/metrics");
  revalidatePath("/s/[slug]", "page");
}

export async function saveMetric(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const input = parse(fd);
    const id = str(fd, "id");
    const details = { source: input.source.type === "api" ? "API" : "uptime check", visible: input.visible };
    if (id) {
      const { sourceChanged } = await updateMetric(s.orgId, s.pageId, id, input);
      await audit(s, "metric.edited", { type: "metric", id, name: input.name }, { ...details, dataReset: sourceChanged });
      done();
      return sourceChanged ? "Saved. The data source changed, so the chart starts fresh." : "Saved";
    }
    const newId = await createMetric(s.orgId, s.pageId, input);
    await audit(s, "metric.created", { type: "metric", id: newId, name: input.name }, details);
    done();
    return input.source.type === "api" ? `Added ${input.name}. Send it values with the API (see below).` : `Added ${input.name}. It fills in as the check runs.`;
  });
}

export async function toggleMetric(fd: FormData) {
  const s = await requireEditor();
  const visible = str(fd, "visible") === "true";
  await setMetricVisible(s.orgId, str(fd, "id"), visible);
  const name = (await refs.metrics(s.orgId).doc(str(fd, "id")).get()).data()?.name;
  await audit(s, visible ? "metric.shown" : "metric.hidden", { type: "metric", id: str(fd, "id"), name });
  done();
}

export async function reorderMetric(fd: FormData) {
  const s = await requireEditor();
  await moveMetric(s.orgId, s.pageId, str(fd, "id"), str(fd, "dir") === "up" ? "up" : "down");
  done();
}

export async function removeMetric(fd: FormData) {
  const s = await requireEditor();
  const m = await deleteMetric(s.orgId, str(fd, "id"));
  if (m) await audit(s, "metric.deleted", { type: "metric", id: m.id, name: m.name });
  done();
}
