"use server";
import { revalidatePath } from "next/cache";
import { apiKeyInputSchema, assertFeature } from "@systemvigil/core";
import { createApiKey, getEntitlements, revokeApiKey } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, str } from "@/lib/actions-util";

export type NewKeyResult = { error?: string; ok?: string; key?: string } | null;

export async function newApiKey(_: NewKeyResult, fd: FormData): Promise<NewKeyResult> {
  let key = "";
  const res = await attempt(async () => {
    const s = await requireEditor();
    assertFeature(await getEntitlements(s.orgId), "developerApi", "The API");
    const input = apiKeyInputSchema.parse({ name: str(fd, "name"), scope: str(fd, "scope") || "read" });
    const created = await createApiKey(s, input);
    key = created.key;
    await audit(s, "apikey.created", { type: "apikey", id: created.id, name: input.name }, { scope: input.scope });
    revalidatePath("/dashboard/api");
    return `Created ${input.name}`;
  });
  return res?.error ? res : { ...res, key };
}

export async function revokeKey(fd: FormData) {
  const s = await requireEditor();
  const k = await revokeApiKey(s.orgId, str(fd, "id"));
  if (k) await audit(s, "apikey.revoked", { type: "apikey", id: k.id, name: k.name });
  revalidatePath("/dashboard/api");
}
