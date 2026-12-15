import Link from "next/link";
import { requireSession } from "@/lib/session";
import { loadMaintenances } from "@/lib/data";
import { PageHeader } from "@/components/page-header";
import { fmtDateTime } from "@/components/status";

export const metadata = { title: "Maintenance" };
const BADGE: Record<string, string> = { scheduled: "bg-sky-100 text-sky-800", in_progress: "bg-indigo-100 text-indigo-800", completed: "bg-emerald-100 text-emerald-800", cancelled: "bg-slate-100 text-slate-600" };


export default async function Page() {
  const s = await requireSession();
  const items = await loadMaintenances(s);
  return (
    <>
      <PageHeader title="Scheduled maintenance" actions={<Link className="btn-primary" href="/dashboard/maintenance/new">Schedule maintenance</Link>} />
      <section className="card overflow-hidden">
        {items.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-slate-500">No maintenance scheduled.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((m) => (
              <li key={m.id}>
                <Link href={`/dashboard/maintenance/${m.id}`} className="flex items-center gap-3 px-5 py-3.5 hover:bg-slate-50">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{m.title}</div>
                    <div className="text-xs text-slate-500">{fmtDateTime(m.scheduledStart)} → {fmtDateTime(m.scheduledEnd)}</div>
                  </div>
                  {m.internal && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">internal</span>}
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[m.status]}`}>{m.status.replace("_", " ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
