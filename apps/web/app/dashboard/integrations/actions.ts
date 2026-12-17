"use server";
import { revalidatePath } from "next/cache";
import { assertFeature, integrationInputSchema, INTEGRATION_LABELS, type Feature, type IntegrationType, type Page } from "@systemvigil/core";
import {
  appUrl,
  createIntegration,
  deleteIntegration,
  getEntitlements,
  refs,
  rotateWebhookSecret,
  sendTest,
  updateIntegration,
  withId,
} from "@systemvigil/db";
import type { Session } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

const FEATURE: Record<IntegrationType, Feature> = { webhook: "webhookNotifications", slack: "slack", msteams: "msTeams" };

async function assertPlanAllows(s: Session, type: IntegrationType) {
  assertFeature(await getEntitlements(s.orgId), FEATURE[type], `${INTEGRATION_LABELS[type]} notifications`);
}

async function load(s: Session, id: string) {
  const snap = await refs.integrations(s.orgId).doc(id).get();
  if (!snap.exists) throw new Error("That integration was deleted");
  return snap.data() as { type: IntegrationType; name: string };
}

function parse(fd: FormData) {
  return integrationInputSchema.parse({
    type: str(fd, "type"),
    name: str(fd, "name"),
    url: str(fd, "url"),
    audience: str(fd, "audience") || "public",
    componentIds: list(fd, "componentIds"),
    groupIds: list(fd, "groupIds"),
    events: list(fd, "events"),
    impacts: list(fd, "impacts"),
  });
}

export async function saveIntegration(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const id = str(fd, "id");
    if (id) {
      const existing = await load(s, id);
      fd.set("type", existing.type); // type can't change after creation
    }
    const input = parse(fd);
    await assertPlanAllows(s, input.type);
    const details = { kind: INTEGRATION_LABELS[input.type], audience: input.audience, events: input.events.length };
    if (id) {
      await updateIntegration(s.orgId, id, input);
      await audit(s, "integration.edited", { type: "integration", id, name: input.name }, details);
      revalidatePath("/dashboard/integrations");
      return "Saved";
    }
    const created = await createIntegration(s.orgId, input);
    await audit(s, "integration.created", { type: "integration", id: created.id, name: input.name }, details);
    revalidatePath("/dashboard/integrations");
    return created.secret
      ? `Added ${input.name}. Its signing secret is under "Signing secret" on the card.`
      : `Added ${input.name}. Use "Send test" to check it.`;
  });
}

export async function toggleIntegration(fd: FormData) {
  const s = await requireEditor();
  const id = str(fd, "id");
  const on = str(fd, "enabled") === "true";
  const existing = await load(s, id);
  if (on) await assertPlanAllows(s, existing.type);
  await updateIntegration(s.orgId, id, { enabled: on });
  await audit(s, on ? "integration.turned_on" : "integration.turned_off", { type: "integration", id, name: existing.name });
  revalidatePath("/dashboard/integrations");
}

export async function removeIntegration(fd: FormData) {
  const s = await requireEditor();
  const id = str(fd, "id");
  const existing = await load(s, id);
  await deleteIntegration(s.orgId, id);
  await audit(s, "integration.deleted", { type: "integration", id, name: existing.name });
  revalidatePath("/dashboard/integrations");
}

export async function rotateSecret(fd: FormData) {
  const s = await requireEditor();
  const id = str(fd, "id");
  const existing = await load(s, id);
  if (existing.type !== "webhook") throw new Error("Only webhooks have a signing secret");
  await rotateWebhookSecret(s.orgId, id);
  await audit(s, "integration.secret_rotated", { type: "integration", id, name: existing.name });
  revalidatePath("/dashboard/integrations");
}

export async function testIntegration(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const id = str(fd, "id");
    const existing = await load(s, id);
    await assertPlanAllows(s, existing.type);
    const page = withId<Page>(await refs.page(s.orgId, s.pageId).get());
    const r = await sendTest(s.orgId, id, { name: page.name, url: appUrl(`/s/${page.slug}`), brandColor: page.branding.brandColor });
    revalidatePath("/dashboard/integrations");
    if (!r.ok) throw new Error(`Test failed: ${r.error ?? `HTTP ${r.status}`}`);
    return `Test delivered${r.status ? ` (HTTP ${r.status})` : ""}`;
  });
}
