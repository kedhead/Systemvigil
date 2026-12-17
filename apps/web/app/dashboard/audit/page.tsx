import Link from "next/link";
import { AUDIT_AREAS, auditArea, auditVerb, hasFeature, type AuditEntry } from "@systemvigil/core";
import { getEntitlements, listAudit } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { PlanNote } from "@/components/plan-note";
import { fmtDateTime } from "@/components/status";

export const metadata = { title: "Audit trail" };

const PAGE = 100;
const AREAS = [...new Set(Object.values(AUDIT_AREAS))];

function details(e: AuditEntry) {
  if (!e.details) return null;
  return Object.entries(e.details)
    .filter(([, v]) => v !== null && v !== "")
    .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${v}`)
    .join(" · ");
}

export default async function Page({ searchParams }: { searchParams: Promise<{ before?: string; area?: string }> }) {
  const s = await requireSession();
  const { before, area } = await searchParams;
  const plan = await getEntitlements(s.orgId);
  const allowed = hasFeature(plan, "auditTrail") && s.role !== "member";

  if (!allowed) {
    return (
      <>
        <PageHeader title="Audit trail" description="Who changed what, and when: every incident, setting, member and subscriber change." />
        {s.role === "member" ? (
          <div className="card p-6 text-sm text-slate-600">Only owners and admins can see the audit trail.</div>
        ) : (
          <PlanNote>The audit trail is part of the Business plan. We&apos;re already recording it, so your full history is there the day you upgrade.</PlanNote>
        )}
      </>
    );
  }

  const beforeMs = Number(before) || undefined;
  // Area filter runs over a wider window so a quiet area still fills the page.
  const raw = await listAudit(s.orgId, { before: beforeMs, limit: area ? PAGE * 5 : PAGE });
  const entries = (area ? raw.filter((e) => auditArea(e.action) === area) : raw).slice(0, PAGE);
  const last = raw.at(-1);
  const more = raw.length === (area ? PAGE * 5 : PAGE) && last;
  const q = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]);
    return u.size ? `?${u}` : "";
  };

  return (
    <>
      <PageHeader title="Audit trail" description="Who changed what, and when. Includes changes made by uptime checks and scheduled maintenance." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href="/dashboard/audit" className={`rounded-full px-3 py-1 text-sm ${!area ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>All</Link>
        {AREAS.map((a) => (
          <Link key={a} href={`/dashboard/audit${q({ area: a })}`} className={`rounded-full px-3 py-1 text-sm ${area === a ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{a}</Link>
        ))}
        <a href="/dashboard/audit/export" className="btn-secondary ml-auto px-3 py-1 text-sm">Export CSV</a>
      </div>
      <section className="card divide-y divide-slate-100">
        {entries.length === 0 && <p className="p-6 text-sm text-slate-500">Nothing here yet.</p>}
        {entries.map((e) => (
          <div key={e.id} className="grid gap-1 p-4 sm:grid-cols-[170px_1fr]">
            <div className="text-xs text-slate-500">{fmtDateTime(e.at)}</div>
            <div className="min-w-0 text-sm">
              <div>
                <span className="font-medium">{e.actorEmail ?? "System"}</span>{" "}
                <span className="text-slate-500">·</span>{" "}
                <span className="text-slate-500">{auditArea(e.action)}:</span> {auditVerb(e.action)}
                {e.target?.name && <> <span className="font-medium">{e.target.name}</span></>}
                {e.via !== "dashboard" && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] uppercase text-slate-500">{e.via}</span>}
              </div>
              {details(e) && <div className="mt-0.5 truncate text-xs text-slate-500">{details(e)}</div>}
            </div>
          </div>
        ))}
      </section>
      {more && (
        <div className="mt-4 text-center">
          <Link className="btn-secondary px-4 py-1.5 text-sm" href={`/dashboard/audit${q({ area, before: String(last.at) })}`}>Older</Link>
        </div>
      )}
    </>
  );
}
