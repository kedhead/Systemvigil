import { requireSession } from "@/lib/session";
import { loadComponents, loadSubscribers } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { ConfirmButton } from "@/components/action-form";
import { timeAgo } from "@/components/status";
import { removeSubscriber } from "./actions";

export const metadata = { title: "Subscribers" };

export default async function Page() {
  const s = await requireSession();
  const [subs, { components }] = await Promise.all([loadSubscribers(s), loadComponents(s)]);
  const name = new Map(components.map((c) => [c.id, c.name]));
  const confirmed = subs.filter((x) => x.confirmed).length;
  return (
    <>
      <PageHeader title="Subscribers" description="People who get email updates from your status page. They sign up on the page and confirm by email." />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><div className="text-sm text-slate-500">Confirmed</div><div className="mt-1 text-2xl font-semibold">{confirmed}</div></div>
        <div className="card p-5"><div className="text-sm text-slate-500">Pending confirmation</div><div className="mt-1 text-2xl font-semibold">{subs.length - confirmed}</div></div>
      </div>
      <section className="card overflow-hidden">
        {subs.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No subscribers yet. Visitors can subscribe from your status page.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-5 py-2.5">Email</th><th className="px-5 py-2.5">Components</th><th className="px-5 py-2.5">Status</th><th /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {subs.map((x) => (
                <tr key={x.id}>
                  <td className="px-5 py-3 font-medium">{x.target}</td>
                  <td className="px-5 py-3 text-slate-600">{x.componentIds.length ? x.componentIds.map((id) => name.get(id) ?? "removed").join(", ") : "All"}</td>
                  <td className="px-5 py-3">{x.confirmed ? <span className="text-emerald-700">Confirmed {x.confirmedAt ? timeAgo(x.confirmedAt) : ""}</span> : <span className="text-amber-700">Pending</span>}</td>
                  <td className="px-5 py-3 text-right">
                    <form action={removeSubscriber}><input type="hidden" name="id" value={x.id} /><ConfirmButton className="text-xs text-slate-400 hover:text-rose-600" message={`Remove ${x.target}?`}>Remove</ConfirmButton></form>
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
