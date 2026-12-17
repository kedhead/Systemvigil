"use server";
import { revalidatePath } from "next/cache";
import { assertFeature, normalizeHostname, pageSettingsSchema } from "@systemvigil/core";
import { changeSlug, checkCustomDomain, getEntitlements, rebuildSummary, refs, removeCustomDomain, setCustomDomain } from "@systemvigil/db";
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

export async function connectDomain(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    assertFeature(await getEntitlements(s.orgId), "customDomain", "A custom domain");
    const own = [process.env.STATUS_ROOT_DOMAIN ?? "", (() => { try { return new URL(process.env.APP_URL ?? "").hostname; } catch { return ""; } })()];
    const hostname = normalizeHostname(str(fd, "hostname"), own);
    const d = await setCustomDomain(s.orgId, s.pageId, hostname);
    await audit(s, "page.domain_added", { type: "page", id: s.pageId, name: hostname });
    revalidatePath("/dashboard/settings");
    return `Now add the DNS record below for ${d.hostname}, then press Check DNS.`;
  });
}

export async function checkDomain(_: ActionResult, _fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const before = (await refs.page(s.orgId, s.pageId).get()).data()?.domain?.state;
    const d = await checkCustomDomain(s.orgId, s.pageId);
    if (!d) throw new Error("No custom domain set");
    if (d.state === "active" && before !== "active") {
      await audit(s, "page.domain_live", { type: "page", id: s.pageId, name: d.hostname });
      await rebuildSummary(s.orgId, s.pageId);
    }
    revalidatePath("/dashboard", "layout");
    return d.state === "active" ? `${d.hostname} is live.` : d.verified ? "Ownership confirmed. Finish the remaining records below." : "Not there yet.";
  });
}

export async function disconnectDomain() {
  const s = await requireEditor();
  const host = await removeCustomDomain(s.orgId, s.pageId);
  if (host) await audit(s, "page.domain_removed", { type: "page", id: s.pageId, name: host });
  await rebuildSummary(s.orgId, s.pageId);
  revalidatePath("/dashboard", "layout");
}
