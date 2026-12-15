import type { Template } from "@systemvigil/core";
import { firestore } from "./admin";
import { withId } from "./refs";

const col = (orgId: string) => firestore().collection(`orgs/${orgId}/templates`);

export type TemplateInput = Omit<Template, "id" | "createdAt" | "updatedAt">;

export async function listTemplates(orgId: string, kind?: Template["kind"]): Promise<Template[]> {
  const snap = await col(orgId).get();
  return snap.docs.map((d) => withId<Template>(d)).filter((t) => !kind || t.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getTemplate(orgId: string, id: string): Promise<Template | null> {
  if (!id) return null;
  const snap = await col(orgId).doc(id).get();
  return snap.exists ? withId<Template>(snap) : null;
}

export async function saveTemplate(orgId: string, input: TemplateInput, id?: string, now = Date.now()) {
  if (id) {
    await col(orgId).doc(id).update({ ...input, updatedAt: now });
    return id;
  }
  const ref = col(orgId).doc();
  await ref.set({ ...input, createdAt: now, updatedAt: now });
  return ref.id;
}

export async function deleteTemplate(orgId: string, id: string) {
  await col(orgId).doc(id).delete();
}
