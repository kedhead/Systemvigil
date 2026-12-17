"use server";
import { revalidatePath } from "next/cache";
import { assertFeature, integrationInputSchema, INTEGRATION_FEATURE, INTEGRATION_LABELS, X_POST_URL, xCredentialsSchema, type IntegrationType, type Page } from "@systemvigil/core";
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
  xVerify,
} from "@systemvigil/db";
import type { Session } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, list, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

async function assertPlanAllows(s: Session, type: IntegrationType) {
  assertFeature(await getEntitlements(s.orgId), INTEGRATION_FEATURE[type], `${INTEGRATION_LABELS[type]} notifications`);
}

async function load(s: Session, id: string) {
  const snap = await refs.integrations(s.orgId).doc(id).get();
  if (!snap.exists) throw new Error("That integration was deleted");
  return snap.data() as { type: IntegrationType; name: string };
}

function parse(fd: FormData) {
  const isX = str(fd, "type") === "x";
  return integrationInputSchema.parse({
    type: str(fd, "type"),
    name: str(fd, "name"),
    // X: fixed endpoint, and public updates only (it's a public account).
    url: isX ? X_POST_URL : str(fd, "url"),
    audience: isX ? "public" : str(fd, "audience") || "public",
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
    if (input.type === "x") throw new Error("Use the Connect X form");
    const created = await createIntegration(s.orgId, input);
    await audit(s, "integration.created", { type: "integration", id: created.id, name: input.name }, details);
    revalidatePath("/dashboard/integrations");
    return created.secret
      ? `Added ${input.name}. Its signing secret is under "Signing secret" on the card.`
      : `Added ${input.name}. Use "Send test" to check it.`;
  });
}

/** Connect an X account with the customer's own app keys. We check them with X before saving. */
export async function connectX(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    await assertPlanAllows(s, "x");
    const credentials = xCredentialsSchema.parse({
      apiKey: str(fd, "apiKey"),
      apiSecret: str(fd, "apiSecret"),
      accessToken: str(fd, "accessToken"),
      accessSecret: str(fd, "accessSecret"),
    });
    fd.set("type", "x");
    const v = await xVerify(credentials);
    if (!v.ok) throw new Error(`Couldn't connect: ${v.error}`);
    if (!str(fd, "name")) fd.set("name", `@${v.handle}`);
    const input = parse(fd);
    const created = await createIntegration(s.orgId, input, Date.now(), { credentials, handle: v.handle });
    await audit(s, "integration.created", { type: "integration", id: created.id, name: input.name }, { kind: INTEGRATION_LABELS.x, account: `@${v.handle}`, events: input.events.length });
    revalidatePath("/dashboard/integrations");
    return `Connected @${v.handle}. Public updates you choose below will be posted there.`;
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
    if (existing.type === "x") return "Keys work. Nothing was posted.";
    return `Test delivered${r.status ? ` (HTTP ${r.status})` : ""}`;
  });
}
