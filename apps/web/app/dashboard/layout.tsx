import Link from "next/link";
import { requireSession } from "@/lib/session";
import { loadPage } from "@/lib/data";
import { Logo } from "@/components/status";
import { NavLink } from "@/components/nav-link";
import { SignOutButton } from "@/components/sign-out";
import { getEntitlements } from "@systemvigil/db";

const NAV = [
  ["/dashboard", "Overview"],
  ["/dashboard/components", "Components"],
  ["/dashboard/locations", "Locations"],
  ["/dashboard/incidents", "Incidents"],
  ["/dashboard/maintenance", "Maintenance"],
  ["/dashboard/templates", "Templates"],
  ["/dashboard/monitors", "Uptime checks"],
  ["/dashboard/services", "Third-party services"],
  ["/dashboard/metrics", "Metrics"],
  ["/dashboard/subscribers", "Subscribers"],
  ["/dashboard/members", "Members"],
  ["/dashboard/sso", "Single sign-on"],
  ["/dashboard/teams", "Teams"],
  ["/dashboard/integrations", "Integrations"],
  ["/dashboard/api", "API keys"],
  ["/dashboard/alerts", "My alerts"],
  ["/dashboard/settings", "Page settings"],
  ["/dashboard/audit", "Audit trail"],
  ["/dashboard/plan", "Plan & usage"],
] as const;

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const [page, plan] = await Promise.all([loadPage(s), getEntitlements(s.orgId)]);
  const trialDays = plan.trialEndsAt ? Math.max(0, Math.ceil((plan.trialEndsAt - Date.now()) / 86_400_000)) : null;
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-slate-200 bg-white px-3 py-5 md:flex">
        <Link href="/dashboard" className="px-3"><Logo /></Link>
        <div className="mt-6 rounded-xl bg-slate-50 px-3 py-2.5">
          <div className="truncate text-sm font-semibold">{page.name}</div>
          <Link href={`/s/${page.slug}`} target="_blank" className="text-xs text-indigo-600 hover:underline">View status page ↗</Link>
        </div>
        <nav className="mt-4 flex flex-col gap-0.5">
          {NAV.map(([href, label]) => <NavLink key={href} href={href}>{label}</NavLink>)}
        </nav>
        <Link href="/dashboard/plan" className="mx-3 mt-auto mb-3 rounded-lg bg-indigo-50 px-3 py-2 text-xs text-indigo-800 hover:bg-indigo-100">
          <span className="font-semibold">{plan.name}</span>
          {trialDays !== null ? ` trial · ${trialDays} day${trialDays === 1 ? "" : "s"} left` : " plan"}
        </Link>
        <div className="border-t border-slate-100 px-3 pt-4">
          <div className="truncate text-xs text-slate-500">{s.email}</div>
          <SignOutButton />
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:hidden">
          <Logo />
          <Link href={`/s/${page.slug}`} className="text-sm text-indigo-600">Status page ↗</Link>
        </div>
        <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-2 py-2 md:hidden">
          {NAV.map(([href, label]) => <NavLink key={href} href={href}>{label}</NavLink>)}
        </nav>
        <main className="mx-auto max-w-5xl px-4 py-8 md:px-8">{children}</main>
      </div>
    </div>
  );
}
