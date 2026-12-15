import Link from "next/link";
import { requireSession } from "@/lib/session";
import { loadPage } from "@/lib/data";
import { Logo } from "@/components/status";
import { NavLink } from "@/components/nav-link";
import { SignOutButton } from "@/components/sign-out";

const NAV = [
  ["/dashboard", "Overview"],
  ["/dashboard/components", "Components"],
  ["/dashboard/incidents", "Incidents"],
  ["/dashboard/maintenance", "Maintenance"],
  ["/dashboard/templates", "Templates"],
  ["/dashboard/monitors", "Uptime checks"],
  ["/dashboard/subscribers", "Subscribers"],
  ["/dashboard/teams", "Teams"],
  ["/dashboard/alerts", "My alerts"],
  ["/dashboard/settings", "Page settings"],
] as const;

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const s = await requireSession();
  const page = await loadPage(s);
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
        <div className="mt-auto border-t border-slate-100 px-3 pt-4">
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
