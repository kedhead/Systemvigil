"use server";
import { revalidatePath } from "next/cache";
import { assertFeature, cssProblem, hasFeature, normalizeHostname, normalizeLocalPart, pageSettingsSchema, parseAccessList, type Page } from "@systemvigil/core";
import { changeSlug, checkCustomDomain, checkEmailDomain, removeEmailDomain, setEmailDomain, getEntitlements, rebuildSummary, refs, removeCustomDomain, setCustomDomain, setPageAccess, customJsProblem, parseHeadTags, sanitizeCustomHtml } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, bool, str } from "@/lib/actions-util";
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
      "branding.logoUrl": input.logoUrl || null,
      "branding.brandColor": input.brandColor,
      "branding.theme": input.theme,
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

/** White-label and custom CSS (Pro). */
export async function saveAppearance(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const plan = await getEntitlements(s.orgId);
    const hide = bool(fd, "hidePoweredBy");
    const css = String(fd.get("customCss") ?? "").replace(/\r\n/g, "\n").trim();
    if (hide) assertFeature(plan, "whiteLabel", "Hiding \u201cPowered by\u201d");
    if (css) {
      assertFeature(plan, "customCss", "Custom CSS");
      const problem = cssProblem(css);
      if (problem) throw new Error(problem);
    }
    const ref = refs.page(s.orgId, s.pageId);
    const before = (await ref.get()).data()?.branding ?? {};
    await ref.update({
      "branding.hidePoweredBy": hasFeature(plan, "whiteLabel") ? hide : !!before.hidePoweredBy,
      "branding.customCss": css || null,
    });
    const changed = [!!before.hidePoweredBy !== hide && (hide ? "hid Powered by" : "showed Powered by"), (before.customCss ?? "") !== css && "custom CSS"].filter(Boolean).join(", ");
    if (changed) await audit(s, "page.settings_changed", { type: "page", id: s.pageId }, { changed, cssLength: css.length });
    await rebuildSummary(s.orgId, s.pageId);
    revalidatePath("/dashboard", "layout");
    return "Appearance saved";
  });
}

export async function saveEmailDomain(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    assertFeature(await getEntitlements(s.orgId), "customEmailDomain", "Sending from your own email domain");
    const [local, domainPart] = str(fd, "address").split("@");
    if (!local || !domainPart) throw new Error("Enter a full address, e.g. status@yourcompany.com");
    const domain = normalizeHostname(domainPart);
    const localPart = normalizeLocalPart(local);
    const fromName = str(fd, "fromName").slice(0, 80) || null;
    const d = await setEmailDomain(s.orgId, s.pageId, { domain, localPart, fromName });
    await audit(s, "page.email_domain_added", { type: "page", id: s.pageId, name: `${localPart}@${domain}` });
    revalidatePath("/dashboard/settings");
    return d.state === "verified" ? `Emails now come from ${localPart}@${domain}.` : `Add the DNS records below for ${domain}, then press Check records.`;
  });
}

export async function verifyEmailDomain(_: ActionResult, _fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const before = (await refs.page(s.orgId, s.pageId).get()).data()?.emailDomain?.state;
    const d = await checkEmailDomain(s.orgId, s.pageId);
    if (!d) throw new Error("No email domain set");
    if (d.state === "verified" && before !== "verified") await audit(s, "page.email_domain_verified", { type: "page", id: s.pageId, name: d.domain });
    revalidatePath("/dashboard/settings");
    if (d.message && d.state !== "verified") throw new Error(d.message);
    return d.state === "verified" ? `Verified. Subscriber emails now come from ${d.localPart}@${d.domain}.` : "Not verified yet. DNS changes can take a while; we keep checking.";
  });
}

export async function disconnectEmailDomain() {
  const s = await requireEditor();
  const d = await removeEmailDomain(s.orgId, s.pageId);
  if (d) await audit(s, "page.email_domain_removed", { type: "page", id: s.pageId, name: d });
  revalidatePath("/dashboard/settings");
}

/** Private page: who can see it (Business). Turning it off is always allowed. */
export async function savePrivacy(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const on = bool(fd, "private");
    const list = parseAccessList(str(fd, "allow"));
    if (on) assertFeature(await getEntitlements(s.orgId), "privateMode", "A private status page");
    const before = ((await refs.page(s.orgId, s.pageId).get()).data() as Page | undefined)?.access;
    await setPageAccess(s.orgId, s.pageId, { private: on, ...list });
    if (!!before?.private !== on) await audit(s, on ? "page.made_private" : "page.made_public", { type: "page", id: s.pageId });
    const added = [...list.emails, ...list.domains].filter((x) => !before?.emails.includes(x) && !before?.domains.includes(x));
    const removed = [...(before?.emails ?? []), ...(before?.domains ?? [])].filter((x) => !list.emails.includes(x) && !list.domains.includes(x));
    if (added.length || removed.length) await audit(s, "page.viewers_changed", { type: "page", id: s.pageId }, { added: added.slice(0, 50).join(", ") || null, removed: removed.slice(0, 50).join(", ") || null });
    revalidatePath("/dashboard", "layout");
    return on ? "Saved. Only the people you allowed can see the page now (it can take up to 30 seconds everywhere)." : "Saved. The page is public.";
  });
}

/** Custom header/footer HTML, head tags and JavaScript (Business). */
export async function saveCustomCode(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const plan = await getEntitlements(s.orgId);
    const raw = (k: string) => String(fd.get(k) ?? "").replace(/\r\n/g, "\n").trim();
    const [header, footer, head, js] = [raw("customHeaderHtml"), raw("customFooterHtml"), raw("customHeadTags"), raw("customJs")];
    if (header || footer) assertFeature(plan, "customHtml", "Custom HTML");
    if (head) assertFeature(plan, "customHeaders", "Custom head tags");
    if (js) assertFeature(plan, "customJs", "Custom JavaScript");
    const problem = js ? customJsProblem(js) : null;
    if (problem) throw new Error(problem);
    const h = sanitizeCustomHtml(header);
    const f = sanitizeCustomHtml(footer);
    const { tags, dropped } = parseHeadTags(head);
    const ref = refs.page(s.orgId, s.pageId);
    const before = ((await ref.get()).data() as Page | undefined)?.branding ?? ({} as Page["branding"]);
    await ref.update({
      "branding.customHeaderHtml": h || null,
      "branding.customFooterHtml": f || null,
      "branding.customHeadTags": head || null,
      "branding.customJs": js || null,
    });
    const changed = [
      (before.customHeaderHtml ?? "") !== h && "header HTML", (before.customFooterHtml ?? "") !== f && "footer HTML",
      (before.customHeadTags ?? "") !== head && "head tags", (before.customJs ?? "") !== js && "JavaScript",
    ].filter(Boolean).join(", ");
    if (changed) await audit(s, "page.settings_changed", { type: "page", id: s.pageId }, { changed, jsLength: js.length });
    await rebuildSummary(s.orgId, s.pageId);
    revalidatePath("/dashboard", "layout");
    const notes = [
      (h !== header || f !== footer) && "We removed parts of your HTML that aren't allowed (scripts, event handlers, frames, forms or non-https links).",
      dropped > 0 && `${dropped} head tag${dropped === 1 ? " wasn't" : "s weren't"} allowed and will be skipped (${tags.length} kept).`,
    ].filter(Boolean);
    return ["Custom code saved.", ...notes].join(" ");
  });
}
