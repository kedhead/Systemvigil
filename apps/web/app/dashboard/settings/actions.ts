"use server";
import { revalidatePath } from "next/cache";
import { pageSettingsSchema } from "@systemvigil/core";
import { changeSlug, rebuildSummary, refs } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, str } from "@/lib/actions-util";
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
    await changeSlug(s.orgId, s.pageId, input.slug);
    await refs.page(s.orgId, s.pageId).update({
      name: input.name,
      homepageUrl: input.homepageUrl || null,
      branding: { logoUrl: input.logoUrl || null, brandColor: input.brandColor, theme: input.theme },
    });
    await rebuildSummary(s.orgId, s.pageId);
    revalidatePath("/dashboard", "layout");
    return "Settings saved";
  });
}
