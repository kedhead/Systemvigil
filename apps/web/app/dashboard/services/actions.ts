"use server";
import { revalidatePath } from "next/cache";
import { createExternalSource, deleteExternalSource, getEntitlements, previewVendor, refs, setExternalSourceEnabled, type VendorPreview } from "@systemvigil/db";
import { assertFeature } from "@systemvigil/core";
import { requireEditor } from "@/lib/session";
import { attempt, audit, bool, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export type PreviewResult = { error?: string; preview?: VendorPreview } | null;

/** Step 1: read the vendor's page so the form can list its components. */
export async function lookUpVendor(url: string): Promise<PreviewResult> {
  try {
    const s = await requireEditor();
    assertFeature(await getEntitlements(s.orgId), "externalMonitoring", "Third-party service monitoring");
    return { preview: await previewVendor(url) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't read that status page" };
  }
}

export async function addExternalSource(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const src = await createExternalSource(s.orgId, s.pageId, {
      url: str(fd, "url"),
      componentId: str(fd, "componentId"),
      vendorComponentId: str(fd, "vendorComponentId") || null,
      autoIncident: bool(fd, "autoIncident"),
    });
    const comp = (await refs.components(s.orgId, s.pageId).doc(src.componentId).get()).data()?.name ?? "component";
    const what = src.vendorComponentName ? `${src.vendorName} ${src.vendorComponentName}` : src.vendorName;
    await audit(s, "external.created", { type: "external", id: src.id, name: what }, { component: comp, url: src.url, autoIncident: src.autoIncident });
    revalidatePath("/dashboard", "layout");
    return `${comp} now follows ${what}. We check every 5 minutes.`;
  });
}

export async function toggleExternalSource(fd: FormData) {
  const s = await requireEditor();
  const enabled = str(fd, "enabled") === "true";
  const src = await setExternalSourceEnabled(s.orgId, str(fd, "id"), enabled);
  if (src) await audit(s, enabled ? "external.resumed" : "external.paused", { type: "external", id: src.id, name: src.vendorName });
  revalidatePath("/dashboard/services");
}

export async function removeExternalSource(fd: FormData) {
  const s = await requireEditor();
  const src = await deleteExternalSource(s.orgId, str(fd, "id"));
  if (src) await audit(s, "external.deleted", { type: "external", id: src.id, name: src.vendorName }, { url: src.url });
  revalidatePath("/dashboard", "layout");
}
