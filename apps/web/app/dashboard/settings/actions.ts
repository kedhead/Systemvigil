"use server";
import { revalidatePath } from "next/cache";
import { pageSettingsSchema } from "@systemvigil/core";
import { changeSlug, rebuildSummary, refs } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

export async function saveSettings(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const input = pageSettingsSchema.parse({
      name: str(fd, "name"),
      slug: str(fd, "slug").toLowerCase(),
      homepageUrl: str(fd, "homepageUrl"),
      logoUrl: str(fd, "logoUrl"),
      brandColor: str(fd, "brandColor"),
      theme: str(fd, "theme"),
    });
    const before = (await refs.page(s.orgId, s.pageId).get()).data();
    await changeSlug(s.orgId, s.pageId, input.slug);
    await refs.page(s.orgId, s.pageId).update({
      name: input.name,
      homepageUrl: input.homepageUrl || null,
      branding: { logoUrl: input.logoUrl || null, brandColor: input.brandColor, theme: input.theme },
    });
    const changed = [
      before?.name !== input.name && "title", before?.slug !== input.slug && "address",
      (before?.homepageUrl ?? "") !== (input.homepageUrl ?? "") && "website",
      ((before?.branding?.logoUrl ?? null) !== (input.logoUrl || null) || before?.branding?.brandColor !== input.brandColor || before?.branding?.theme !== input.theme) && "branding",
    ].filter(Boolean).join(", ");
    if (changed) await audit(s, "page.settings_changed", { type: "page", id: s.pageId, name: input.name }, { changed, ...(before?.slug !== input.slug ? { from: before?.slug ?? null, to: input.slug } : {}) });
    await rebuildSummary(s.orgId, s.pageId);
    revalidatePath("/dashboard", "layout");
    return "Settings saved";
  });
}
