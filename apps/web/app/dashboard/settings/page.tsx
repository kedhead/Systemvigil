import { requireSession } from "@/lib/session";
import { loadPage } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { hasFeature } from "@systemvigil/core";
import { getEntitlements, publicPageUrl } from "@systemvigil/db";
import { CopyField } from "@/components/copy-field";
import { PlanNote } from "@/components/plan-note";
import { saveSettings } from "./actions";

export const metadata = { title: "Page settings" };

export default async function Page() {
  const s = await requireSession();
  const [page, plan] = await Promise.all([loadPage(s), getEntitlements(s.orgId)]);
  const url = (p = "") => publicPageUrl(page.slug, p);
  const embed = (p: string) => url("").replace(`/s/${page.slug}`, `/embed/${page.slug}${p}`);
  const badgeUrl = url("/badge.svg");
  return (
    <>
      <PageHeader title="Page settings" description="Branding and address of your public status page." />
      <ActionForm action={saveSettings} className="card max-w-2xl space-y-5 p-6">
        <div>
          <label className="label" htmlFor="name">Page title</label>
          <input id="name" name="name" className="input" defaultValue={page.name} required />
        </div>
        <div>
          <label className="label" htmlFor="slug">Address</label>
          <div className="flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-indigo-500">
            <span className="pl-3 text-sm text-slate-400">/s/</span>
            <input id="slug" name="slug" className="w-full rounded-lg bg-transparent px-1 py-2 text-sm outline-none" defaultValue={page.slug} required />
          </div>
          <p className="hint">Changing this breaks old links. Custom domains arrive in the MVP.</p>
        </div>
        <div>
          <label className="label" htmlFor="homepageUrl">Your website</label>
          <input id="homepageUrl" name="homepageUrl" type="url" className="input" defaultValue={page.homepageUrl ?? ""} placeholder="https://example.com" />
        </div>
        <div>
          <label className="label" htmlFor="logoUrl">Logo URL</label>
          <input id="logoUrl" name="logoUrl" type="url" className="input" defaultValue={page.branding.logoUrl ?? ""} placeholder="https://example.com/logo.svg" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="brandColor">Brand color</label>
            <div className="flex items-center gap-2">
              <input id="brandColor" name="brandColor" type="color" defaultValue={page.branding.brandColor} className="h-10 w-14 cursor-pointer rounded-lg border border-slate-300 bg-white p-1" />
              <span className="text-xs text-slate-500">Used for buttons and accents</span>
            </div>
          </div>
          <div>
            <label className="label" htmlFor="theme">Theme</label>
            <select id="theme" name="theme" className="input" defaultValue={page.branding.theme}>
              <option value="system">Match visitor&apos;s system</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </div>
        </div>
        <SubmitButton>Save settings</SubmitButton>
      </ActionForm>

      <section id="embeds" className="card mt-8 max-w-2xl space-y-6 p-6">
        <div>
          <h2 className="font-semibold">Feeds & embeds</h2>
          <p className="text-sm text-slate-500">Let people follow your status in their feed reader or calendar, and show it on your own site.</p>
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">RSS and Atom feeds</h3>
          <CopyField label="RSS feed URL" value={url("/feed.rss")} />
          <CopyField label="Atom feed URL" value={url("/feed.atom")} />
          <p className="hint">Incidents and maintenance from the last 90 days. Internal-only updates are never included.</p>
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Maintenance calendar (iCal)</h3>
          {hasFeature(plan, "ical") ? (
            <>
              <CopyField label="Calendar URL" value={url("/calendar.ics")} />
              <p className="hint">Subscribe from Google Calendar, Outlook or Apple Calendar. Windows update by themselves when you reschedule or cancel.</p>
            </>
          ) : (
            <PlanNote>The maintenance calendar is part of the Pro plan.</PlanNote>
          )}
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Status badge</h3>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/s/${page.slug}/badge.svg`} alt="Status badge preview" className="h-5" />
          <CopyField label="Badge markdown" value={`[![Status](${badgeUrl})](${url()})`} />
          <CopyField label="Badge HTML" value={`<a href="${url()}"><img src="${badgeUrl}" alt="Status"></a>`} />
          <p className="hint">For one component, add <code>?component=&lt;id&gt;</code>. Change the left text with <code>?label=API</code>.</p>
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Stats widget</h3>
          <iframe src={`/embed/${page.slug}`} title="Widget preview" width={320} height={120} className="rounded-xl" />
          <CopyField multiline label="Widget HTML" value={`<iframe src="${embed("")}" title="${page.name} status" width="320" height="120" style="border:0" loading="lazy"></iframe>`} />
          <p className="hint">Add <code>?theme=dark</code> to the iframe address for dark backgrounds.</p>
        </div>
      </section>
    </>
  );
}
