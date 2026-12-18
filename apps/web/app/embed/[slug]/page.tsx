import { notFound } from "next/navigation";
import { STATUS_LABELS, aggregateUptime, daysSinceLastIncident } from "@systemvigil/core";
import { getSummaryBySlug, lastPublicIncident, publicPageUrl } from "@systemvigil/db";
import { StatusDot } from "@/components/status";

export const revalidate = 60;
export const metadata = { robots: { index: false } };

/**
 * Stats widget for other websites, shown in an iframe:
 * overall status, 90-day uptime and days since the last incident.
 * ?theme=light|dark
 */
export default async function Widget({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ theme?: string }> }) {
  const [{ slug }, { theme }] = await Promise.all([params, searchParams]);
  const res = await getSummaryBySlug(slug.toLowerCase());
  if (!res || res.summary.page.private) notFound();
  const { summary } = res;
  const last = await lastPublicIncident(res.orgId, res.pageId);
  const uptimes = summary.components.map((c) => aggregateUptime(c.uptime)).filter((v): v is number => v !== null);
  const uptime = uptimes.length ? uptimes.reduce((a, b) => a + b, 0) / uptimes.length : null;
  const days = daysSinceLastIncident(last);
  const dark = theme === "dark";
  return (
    <>
    {/* Let the host page's background show around the rounded corners. */}
    <style>{"html,body{background:transparent!important}"}</style>
    <a
      href={publicPageUrl(summary.page.slug, "", summary.page.host)}
      target="_blank"
      rel="noopener"
      className={`fixed inset-0 flex flex-col justify-between overflow-hidden rounded-xl border p-4 font-sans no-underline ${dark ? "border-slate-700 bg-slate-900 text-slate-100" : "border-slate-200 bg-white text-slate-900"}`}
      style={{ borderTop: `3px solid ${summary.page.branding.brandColor}` }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-sm font-semibold">{summary.page.name}</span>
        <span className={`flex shrink-0 items-center gap-1.5 text-xs font-medium ${dark ? "text-slate-300" : "text-slate-600"}`}>
          <StatusDot status={summary.overall} pulse /> {STATUS_LABELS[summary.overall]}
        </span>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <div>
          <div className="text-xl font-semibold tabular-nums">{uptime === null ? "—" : `${uptime.toFixed(uptime >= 99.995 ? 2 : 3)}%`}</div>
          <div className={`text-[11px] ${dark ? "text-slate-400" : "text-slate-500"}`}>uptime, last 90 days</div>
        </div>
        <div>
          <div className="text-xl font-semibold tabular-nums">{days === null ? "—" : days}</div>
          <div className={`text-[11px] ${dark ? "text-slate-400" : "text-slate-500"}`}>{days === 0 && last && !last.resolvedAt ? "incident in progress" : "days since last incident"}</div>
        </div>
      </div>
    </a>
    </>
  );
}
