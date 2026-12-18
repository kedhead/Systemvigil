import { requireSession } from "@/lib/session";
import { loadComponents, loadSubscribers } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { ComponentPicker } from "@/components/component-picker";
import { GroupChips } from "@/components/alert-fields";
import { timeAgo } from "@/components/status";
import { formatPhone } from "@systemvigil/core";
import { importList, removeSubscriber } from "./actions";

export const metadata = { title: "Subscribers" };

export default async function Page() {
  const s = await requireSession();
  const [subs, { groups, components }] = await Promise.all([loadSubscribers(s), loadComponents(s)]);
  const name = new Map(components.map((c) => [c.id, c.name]));
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const scope = (x: { componentIds: string[]; groupIds?: string[] }) =>
    [...(x.groupIds ?? []).map((id) => `${groupName.get(id) ?? "removed"} (group)`), ...x.componentIds.map((id) => name.get(id) ?? "removed")].join(", ") || "All";
  const confirmed = subs.filter((x) => x.confirmed).length;
  const texted = subs.filter((x) => x.confirmed && x.channel === "sms").length;
  const who = (x: { channel: string; target: string }) => (x.channel === "sms" ? formatPhone(x.target) : x.target);
  return (
    <>
      <PageHeader title="Subscribers" description="People who get email or text updates from your status page. They sign up on the page and confirm by email link or texted code." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><div className="text-sm text-slate-500">Confirmed</div><div className="mt-1 text-2xl font-semibold">{confirmed}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Pending confirmation</div><div className="mt-1 text-2xl font-semibold">{subs.length - confirmed}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Confirmed by text</div><div className="mt-1 text-2xl font-semibold">{texted}</div></div>
      </div>
      {s.role !== "member" && (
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
                  <td className="px-5 py-3">{x.confirmed ? <span className="text-emerald-700">Confirmed {x.confirmedAt ? timeAgo(x.confirmedAt) : ""}</span> : <span className="text-amber-700">Pending</span>}</td>
                  <td className="px-5 py-3 text-right">
                    <form action={removeSubscriber}><input type="hidden" name="id" value={x.id} /><ConfirmButton className="text-xs text-slate-400 hover:text-rose-600" message={`Remove ${who(x)}?`}>Remove</ConfirmButton></form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
