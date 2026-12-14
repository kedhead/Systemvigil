import { requireSession } from "@/lib/session";
import { loadPage } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { saveSettings } from "./actions";

export const metadata = { title: "Page settings" };

export default async function Page() {
  const s = await requireSession();
  const page = await loadPage(s);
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
    </>
  );
}
