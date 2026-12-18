import { requireSession } from "@/lib/session";
import { loadPage } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { CSS_HOOKS, DOMAIN_STATE_LABEL, MAX_CUSTOM_CSS, activeHost, cheapestPlanWith, formatAccessList, hasFeature, isApex } from "@systemvigil/core";
import { getEntitlements, publicPageUrl } from "@systemvigil/db";
import { CopyField } from "@/components/copy-field";
import { PlanNote } from "@/components/plan-note";
import { ConfirmButton } from "@/components/action-form";
import { checkDomain, connectDomain, disconnectDomain, disconnectEmailDomain, saveAppearance, saveCustomCode, saveEmailDomain, savePrivacy, saveSettings, verifyEmailDomain } from "./actions";

export const metadata = { title: "Page settings" };

export default async function Page() {
  const s = await requireSession();
  const [page, plan] = await Promise.all([loadPage(s), getEntitlements(s.orgId)]);
  const host = activeHost(page);
  const url = (p = "") => publicPageUrl(page.slug, p, host);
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
          <p className="hint">Changing this breaks old /s/ links.{host ? ` Your custom domain ${host} keeps working.` : ""}</p>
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

      <section id="privacy" className="card mt-8 max-w-2xl space-y-4 p-6">
        <div>
          <h2 className="font-semibold">Who can see this page</h2>
          <p className="text-sm text-slate-500">Make the page private for internal systems or key customers. Viewers sign in with a link we email them; your team members can always see it.</p>
        </div>
        {!hasFeature(plan, "privateMode") && !page.access?.private ? (
          <PlanNote>Private pages are part of the {cheapestPlanWith("privateMode").name} plan.</PlanNote>
        ) : (
          <ActionForm action={savePrivacy} className="space-y-4">
            <div className="space-y-2 text-sm text-slate-700">
              <label className="flex items-start gap-2">
                <input type="radio" name="private" value="false" defaultChecked={!page.access?.private} className="mt-1 accent-indigo-600" />
                <span><span className="font-medium">Public</span> <span className="text-slate-500">Anyone with the link, plus feeds, badge and widget.</span></span>
              </label>
              <label className="flex items-start gap-2">
                <input type="radio" name="private" value="true" defaultChecked={!!page.access?.private} className="mt-1 accent-indigo-600" />
                <span><span className="font-medium">Private</span> <span className="text-slate-500">Only the people below and your team. Hidden from search engines; no feeds, badge, widget or public API.</span></span>
              </label>
            </div>
            <div>
              <label className="label" htmlFor="allow">Allowed viewers</label>
              <textarea id="allow" name="allow" rows={5} spellCheck={false} className="input font-mono text-xs" defaultValue={formatAccessList(page.access ?? { emails: [], domains: [] })} placeholder={"acme.com\npartner@example.org"} />
              <p className="hint">One per line. A domain (<code>acme.com</code>) lets everyone with an address there in; an address lets just that person in. Removing someone locks them out within 30 seconds.</p>
            </div>
            <SubmitButton>Save access</SubmitButton>
          </ActionForm>
        )}
      </section>

      <section id="appearance" className="card mt-8 max-w-2xl space-y-4 p-6">
        <div>
          <h2 className="font-semibold">White-label and custom CSS</h2>
          <p className="text-sm text-slate-500">Make the page fully yours: hide our name and restyle it to match your site.</p>
        </div>
        {!hasFeature(plan, "whiteLabel") && !hasFeature(plan, "customCss") ? (
          <PlanNote>White-label and custom CSS are part of the {cheapestPlanWith("whiteLabel").name} plan.</PlanNote>
        ) : (
          <ActionForm action={saveAppearance} className="space-y-4">
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" name="hidePoweredBy" defaultChecked={!!page.branding.hidePoweredBy} disabled={!hasFeature(plan, "whiteLabel")} className="mt-1 accent-indigo-600" />
              <span>Hide &ldquo;Powered by System Vigil&rdquo; <span className="text-slate-500">on the status page and in subscriber emails</span></span>
            </label>
            {hasFeature(plan, "customCss") && (
              <div>
                <label className="label" htmlFor="customCss">Custom CSS</label>
                <textarea id="customCss" name="customCss" rows={8} maxLength={MAX_CUSTOM_CSS} spellCheck={false} className="input font-mono text-xs" defaultValue={page.branding.customCss ?? ""} placeholder={".sv-header { border-bottom: 1px solid #e2e8f0; }\n.sv-subscribe { border-radius: 999px; }"} />
                <p className="hint">
                  Applies to your public page only. Handy hooks: {CSS_HOOKS.map(([sel, what], i) => <span key={sel}>{i ? ", " : ""}<code>{sel}</code> ({what})</span>)}. Use <code>.dark</code> ancestors for dark mode.
                  No scripts, <code>@import</code> or non-https images.
                </p>
              </div>
            )}
            <SubmitButton>Save appearance</SubmitButton>
          </ActionForm>
        )}
      </section>

      <section id="custom-code" className="card mt-8 max-w-2xl space-y-4 p-6">
        <div>
          <h2 className="font-semibold">Custom HTML and code</h2>
          <p className="text-sm text-slate-500">Add your own header and footer, site verification and icon tags, and scripts such as analytics or a chat widget.</p>
        </div>
        {!hasFeature(plan, "customHtml") && !hasFeature(plan, "customJs") && !hasFeature(plan, "customHeaders") ? (
          <PlanNote>Custom HTML, head tags and JavaScript are part of the {cheapestPlanWith("customHtml").name} plan.</PlanNote>
        ) : (
          <ActionForm action={saveCustomCode} className="space-y-4">
            <div>
              <label className="label" htmlFor="customHeaderHtml">Header HTML <span className="font-normal text-slate-400">(above the page)</span></label>
              <textarea id="customHeaderHtml" name="customHeaderHtml" rows={4} spellCheck={false} className="input font-mono text-xs" defaultValue={page.branding.customHeaderHtml ?? ""} placeholder={'<nav class="my-nav"><a href="https://yourcompany.com">Home</a> <a href="https://yourcompany.com/support">Support</a></nav>'} />
            </div>
            <div>
              <label className="label" htmlFor="customFooterHtml">Footer HTML <span className="font-normal text-slate-400">(below the page)</span></label>
              <textarea id="customFooterHtml" name="customFooterHtml" rows={4} spellCheck={false} className="input font-mono text-xs" defaultValue={page.branding.customFooterHtml ?? ""} placeholder={'<p>© Your Company · <a href="https://yourcompany.com/privacy">Privacy</a></p>'} />
              <p className="hint">Markup and inline styles only. Scripts, event handlers, frames, forms and non-https links are removed. Style it with Custom CSS using <code>.sv-custom-header</code> and <code>.sv-custom-footer</code>.</p>
            </div>
            <div>
              <label className="label" htmlFor="customHeadTags">Head tags</label>
              <textarea id="customHeadTags" name="customHeadTags" rows={3} spellCheck={false} className="input font-mono text-xs" defaultValue={page.branding.customHeadTags ?? ""} placeholder={'<meta name="google-site-verification" content="...">\n<link rel="icon" href="https://yourcompany.com/favicon.ico">'} />
              <p className="hint">For site verification, Open Graph and icons: <code>&lt;meta name|property=… content=…&gt;</code> and <code>&lt;link rel=&quot;icon|apple-touch-icon|preconnect&quot; href=&quot;https://…&quot;&gt;</code>.</p>
            </div>
            <div>
              <label className="label" htmlFor="customJs">JavaScript</label>
              <textarea id="customJs" name="customJs" rows={6} spellCheck={false} className="input font-mono text-xs" defaultValue={page.branding.customJs ?? ""} placeholder={"// e.g. your analytics snippet, without <script> tags\nwindow.dataLayer = window.dataLayer || [];"} disabled={!hasFeature(plan, "customJs")} />
              <p className="hint">
                {host ? <>Runs on <code>{host}</code> only.</> : <>Runs only on your custom domain, so connect one below first.</>} For security it never runs on our own address, where your
                visitors and our dashboard share a site. Paste the code itself, without <code>&lt;script&gt;</code> tags; to load an external script, create the tag in code.
              </p>
            </div>
            <SubmitButton>Save custom code</SubmitButton>
          </ActionForm>
        )}
      </section>

      <section id="domain" className="card mt-8 max-w-2xl space-y-4 p-6">
        <div>
          <h2 className="font-semibold">Custom domain</h2>
          <p className="text-sm text-slate-500">Serve this page at your own address, like status.yourcompany.com, with HTTPS set up for you.</p>
        </div>
        {!hasFeature(plan, "customDomain") ? (
          <PlanNote>Custom domains are part of the {cheapestPlanWith("customDomain").name} plan.</PlanNote>
        ) : !page.domain ? (
          <ActionForm action={connectDomain} className="flex flex-wrap gap-2">
            <input name="hostname" className="input max-w-sm" placeholder="status.yourcompany.com" aria-label="Domain" required />
            <SubmitButton>Connect domain</SubmitButton>
          </ActionForm>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-mono text-sm">{page.domain.hostname}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${page.domain.state === "active" ? "bg-emerald-100 text-emerald-800" : page.domain.state === "error" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}`}>{DOMAIN_STATE_LABEL[page.domain.state]}</span>
              {page.domain.state === "active" && <a href={`https://${page.domain.hostname}`} target="_blank" rel="noreferrer" className="text-sm text-indigo-600 hover:underline">Open ↗</a>}
            </div>
            {page.domain.state !== "active" && (
              <>
                <p className="text-sm text-slate-600">Add {page.domain.records.filter((r) => !r.ok).length === 1 ? "this record" : "these records"} at your DNS provider (where you bought the domain, or Cloudflare, Route 53 and so on):</p>
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Type</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Value</th><th className="px-3 py-2">Status</th></tr></thead>
                    <tbody className="divide-y divide-slate-100 font-mono">
                      {page.domain.records.map((r) => (
                        <tr key={`${r.type}${r.name}${r.value}`}>
                          <td className="px-3 py-2">{r.type}</td>
                          <td className="break-all px-3 py-2">{r.name}</td>
                          <td className="break-all px-3 py-2">{r.value}</td>
                          <td className="px-3 py-2 font-sans">{r.ok ? <span className="text-emerald-700">Found</span> : <span className="text-amber-700">Missing</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="hint">
                  Some DNS hosts add your domain to the name for you: if so, enter only the part before it (e.g. <code>_systemvigil.status</code>).
                  {isApex(page.domain.hostname) ? " A bare domain like yourcompany.com works, but a subdomain such as status.yourcompany.com is easier to set up." : ""}
                  {" "}We check by ourselves every few minutes.
                </p>
              </>
            )}
            {page.domain.message && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{page.domain.message}</p>}
            <div className="flex flex-wrap items-start gap-2">
              <ActionForm action={checkDomain}><SubmitButton className="btn-secondary" pendingText="Checking…">Check DNS</SubmitButton></ActionForm>
              <form action={disconnectDomain}><ConfirmButton className="btn-danger" message={`Disconnect ${page.domain.hostname}? It stops serving your page right away.`}>Disconnect</ConfirmButton></form>
            </div>
            {page.domain.checkedAt && <p className="text-xs text-slate-400">Last checked {new Date(page.domain.checkedAt).toUTCString()}</p>}
          </div>
        )}
      </section>

      <section id="email-domain" className="card mt-8 max-w-2xl space-y-4 p-6">
        <div>
          <h2 className="font-semibold">Email sending address</h2>
          <p className="text-sm text-slate-500">Send subscriber emails from your own address, like status@yourcompany.com, instead of ours.</p>
        </div>
        {!hasFeature(plan, "customEmailDomain") ? (
          <PlanNote>Your own email address is part of the {cheapestPlanWith("customEmailDomain").name} plan.</PlanNote>
        ) : (
          <>
            <ActionForm action={saveEmailDomain} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <div>
                <label className="label" htmlFor="ed-address">From address</label>
                <input id="ed-address" name="address" type="email" className="input" placeholder="status@yourcompany.com" defaultValue={page.emailDomain ? `${page.emailDomain.localPart}@${page.emailDomain.domain}` : ""} required />
              </div>
              <div>
                <label className="label" htmlFor="ed-name">From name</label>
                <input id="ed-name" name="fromName" className="input" placeholder={page.name} defaultValue={page.emailDomain?.fromName ?? ""} />
              </div>
              <SubmitButton>{page.emailDomain ? "Update" : "Set up"}</SubmitButton>
            </ActionForm>
            {page.emailDomain && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm">{page.emailDomain.domain}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${page.emailDomain.state === "verified" ? "bg-emerald-100 text-emerald-800" : page.emailDomain.state === "failed" ? "bg-rose-100 text-rose-800" : "bg-amber-100 text-amber-800"}`}>
                    {page.emailDomain.state === "verified" ? "Verified" : page.emailDomain.state === "failed" ? "Check failed" : "Waiting for DNS"}
                  </span>
                </div>
                {page.emailDomain.state !== "verified" && (
                  <>
                    <p className="text-sm text-slate-600">Add these records at your DNS provider. They let us send for your domain without touching your normal email.</p>
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500"><tr><th className="px-3 py-2">Type</th><th className="px-3 py-2">Name</th><th className="px-3 py-2">Value</th><th className="px-3 py-2">Status</th></tr></thead>
                        <tbody className="divide-y divide-slate-100 font-mono">
                          {page.emailDomain.records.map((r) => (
                            <tr key={`${r.type}${r.name}${r.value}`}>
                              <td className="px-3 py-2">{r.type}{r.priority != null ? ` (priority ${r.priority})` : ""}</td>
                              <td className="break-all px-3 py-2">{r.name}</td>
                              <td className="break-all px-3 py-2">{r.value}</td>
                              <td className="px-3 py-2 font-sans">{r.ok ? <span className="text-emerald-700">Found</span> : <span className="text-amber-700">Missing</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="hint">Until it&apos;s verified, emails keep coming from our address, so nothing breaks in the meantime.</p>
                  </>
                )}
                {page.emailDomain.message && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">{page.emailDomain.message}</p>}
                <div className="flex flex-wrap items-start gap-2">
                  {page.emailDomain.state !== "verified" && <ActionForm action={verifyEmailDomain}><SubmitButton className="btn-secondary" pendingText="Checking…">Check records</SubmitButton></ActionForm>}
                  <form action={disconnectEmailDomain}><ConfirmButton className="btn-danger" message="Stop sending from your domain? Emails go back to our address.">Remove</ConfirmButton></form>
                </div>
              </div>
            )}
          </>
        )}
      </section>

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
