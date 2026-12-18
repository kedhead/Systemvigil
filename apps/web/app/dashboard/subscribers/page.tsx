import { requireSession } from "@/lib/session";
import { loadComponents, loadSubscribers } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { GroupChips } from "@/components/alert-fields";
import { fmtDateTime, timeAgo } from "@/components/status";
import { PlanNote } from "@/components/plan-note";
import { UNCONFIRMED_TTL_DAYS, formatPhone, hasFeature, type ConsentMethod, type Org } from "@systemvigil/core";
import { getEntitlements, listConsentLog, refs, type ConsentAction } from "@systemvigil/db";
import { eraseAction, importList, removeSubscriber, saveMailingAddress } from "./actions";

const METHOD_SHORT: Record<ConsentMethod, string> = {
  web_form: "Signed up on page",
  sms_form: "Signed up by text",
  import_confirmed: "Imported, confirmed",
  import_vouched: "Imported, vouched",
  api: "Added by API",
};

const LOG_LABEL: Record<ConsentAction, string> = {
  requested: "Asked to subscribe",
  confirmed: "Confirmed",
  imported: "Imported",
  unsubscribed: "Unsubscribed",
  opted_out_sms: "Texted STOP",
  removed_by_team: "Removed by your team",
  erased: "Erased on request",
  expired: "Never confirmed, removed",
};

export const metadata = { title: "Subscribers" };

export default async function Page() {
  const s = await requireSession();
  const [subs, { groups, components }, orgSnap, plan] = await Promise.all([loadSubscribers(s), loadComponents(s), refs.org(s.orgId).get(), getEntitlements(s.orgId)]);
  const org = orgSnap.data() as Org | undefined;
  const editor = s.role !== "member";
  const compliance = hasFeature(plan, "complianceTools");
  const log = compliance && editor ? await listConsentLog(s.orgId, 50) : [];
  const name = new Map(components.map((c) => [c.id, c.name]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const scope = (x: { componentIds: string[]; groupIds?: string[] }) =>
    [...(x.groupIds ?? []).map((id) => `${groupName.get(id) ?? "removed"} (group)`), ...x.componentIds.map((id) => name.get(id) ?? "removed")].join(", ") || "All";
  const confirmed = subs.filter((x) => x.confirmed).length;
  const texted = subs.filter((x) => x.confirmed && x.channel === "sms").length;
  const who = (x: { channel: string; target: string }) => (x.channel === "sms" ? formatPhone(x.target) : x.target);
  return (
    <>
      <PageHeader title="Subscribers" description={`People who get email or text updates from your status page. They sign up on the page and confirm by email link or texted code. Sign-ups that aren't confirmed within ${UNCONFIRMED_TTL_DAYS} days are removed.`} />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><div className="text-sm text-slate-500">Confirmed</div><div className="mt-1 text-2xl font-semibold">{confirmed}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Pending confirmation</div><div className="mt-1 text-2xl font-semibold">{subs.length - confirmed}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Confirmed by text</div><div className="mt-1 text-2xl font-semibold">{texted}</div></div>
      </div>
      {editor && (
        <details className="card mb-6 p-5">
          <summary className="cursor-pointer font-semibold">Import subscribers</summary>
          <ActionForm action={importList} className="mt-4 space-y-4" resetOnSuccess>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">Paste addresses</label>
                <textarea name="emails" className="input min-h-28 font-mono text-xs" placeholder={"ann@customer.com\nbob@customer.com"} />
              </div>
              <div>
                <label className="label">Or upload a CSV</label>
                <input type="file" name="file" accept=".csv,.txt,text/csv,text/plain" className="text-sm" />
                <p className="hint">Any column layout works. We pick out the email addresses.</p>
              </div>
            </div>
            <div>
              <span className="label">Subscribe them to <span className="font-normal text-slate-400">(nothing picked = all)</span></span>
              <ComponentPicker groups={groups} components={components} />
            </div>
            {groups.length > 0 && <div><span className="label">Whole groups</span><GroupChips groups={groups} selected={[]} /></div>}
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" name="skipConfirmation" className="mt-0.5 accent-indigo-600" />
              <span>Skip the confirmation email. Only do this if these people already agreed to get updates from you.</span>
            </label>
            <SubmitButton pendingText="Importing…">Import</SubmitButton>
          </ActionForm>
        </details>
      )}
      <section className="card overflow-hidden">
        {subs.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No subscribers yet. Visitors can subscribe from your status page.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-5 py-2.5">Subscriber</th><th className="px-5 py-2.5">Components</th><th className="px-5 py-2.5">Status</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subs.map((x) => (
                <tr key={x.id}>
                  <td className="px-5 py-3 font-medium">{who(x)}{x.channel === "sms" && <span className="ml-2 rounded bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-700">SMS</span>}</td>
                  <td className="px-5 py-3 text-slate-600">{scope(x)}</td>
                  <td className="px-5 py-3">
                    {x.confirmed ? <span className="text-emerald-700">Confirmed {x.confirmedAt ? timeAgo(x.confirmedAt) : ""}</span> : <span className="text-amber-700">Pending</span>}
                    {x.consent && <div className="text-xs text-slate-400" title={x.consent.wording}>{METHOD_SHORT[x.consent.method]}{x.consent.by ? ` by ${x.consent.by}` : ""}</div>}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <form action={removeSubscriber}><input type="hidden" name="id" value={x.id} /><ConfirmButton className="text-xs text-slate-400 hover:text-rose-600" message={`Remove ${who(x)}?`}>Remove</ConfirmButton></form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {editor && (
        <section className="card mt-6 space-y-6 p-5">
          <div>
            <h2 className="font-semibold">Privacy and compliance</h2>
            <p className="mt-1 text-sm text-slate-500">We keep a consent record for every subscriber: how they signed up, the exact wording they agreed to, and when and from where they confirmed.</p>
          </div>
          <ActionForm action={saveMailingAddress} className="space-y-2">
            <label className="label" htmlFor="mailingAddress">Mailing address for email footers</label>
            <textarea id="mailingAddress" name="mailingAddress" className="input min-h-16 text-sm" defaultValue={org?.mailingAddress ?? ""} placeholder={"Acme Inc.\n123 Main St, Suite 4\nSpringfield, IL 62701"} />
            <p className="hint">US anti-spam law (CAN-SPAM) asks for a postal address in update emails. It goes at the bottom of subscriber and confirmation emails.</p>
            <SubmitButton pendingText="Saving…">Save address</SubmitButton>
          </ActionForm>
          {!compliance ? (
            <PlanNote>Consent exports, erasure requests and the consent log are part of the Business plan. Consent is already being recorded for new sign-ups.</PlanNote>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5">
                <div>
                  <div className="font-medium">Export subscribers</div>
                  <p className="text-sm text-slate-500">Every subscriber on every page, with their consent record, as a CSV. Use it for access requests and audits.</p>
                </div>
                <a href="/dashboard/subscribers/export" className="btn-secondary">Export CSV</a>
              </div>
              <ActionForm action={eraseAction} className="space-y-2 border-t border-slate-100 pt-5" resetOnSuccess>
                <label className="label" htmlFor="eraseTarget">Erase a person</label>
                <div className="flex flex-wrap gap-2">
                  <input id="eraseTarget" name="target" className="input max-w-sm" placeholder="ann@customer.com or (555) 123-4567" required />
                  <ConfirmButton message="Erase this person from every page? This can't be undone.">Erase everywhere</ConfirmButton>
                </div>
                <p className="hint">For deletion requests (GDPR, CCPA). Removes the address or number from every page and deletes the record of emails sent to it. This can&apos;t be undone. The consent log keeps only a one-way hash, so you can show the request was handled.</p>
              </ActionForm>
              <div className="border-t border-slate-100 pt-5">
                <div className="font-medium">Consent log</div>
                <p className="mb-3 text-sm text-slate-500">The last 50 sign-ups, confirmations, opt-outs and removals across all pages. Entries are kept for 3 years and never store the address itself.</p>
                {log.length === 0 ? (
                  <p className="text-sm text-slate-400">Nothing yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {log.map((e) => (
                      <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                        <span className="w-40 shrink-0 text-slate-500">{fmtDateTime(e.at)}</span>
                        <span className="font-medium">{LOG_LABEL[e.action] ?? e.action}</span>
                        <span className="text-slate-500">{e.channel === "sms" ? "Text" : "Email"} · <span className="font-mono text-xs" title="SHA-256 of the address">{e.targetHash.slice(0, 10)}</span>{e.by ? ` · ${e.by}` : ""}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
}
