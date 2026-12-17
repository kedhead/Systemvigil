import Link from "next/link";
import type { Metadata } from "next";
import { hasFeature } from "@systemvigil/core";
import { getEntitlements } from "@systemvigil/db";
import { loadPublic } from "@/lib/public";
import { Logo } from "@/components/status";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { summary } = await loadPublic(slug);
  return {
    title: { absolute: `${summary.page.name} status` },
    description: `Live status, incidents and maintenance for ${summary.page.name}.`,
    alternates: {
      types: {
        "application/rss+xml": [{ url: `/s/${summary.page.slug}/feed.rss`, title: `${summary.page.name} status (RSS)` }],
        "application/atom+xml": [{ url: `/s/${summary.page.slug}/feed.atom`, title: `${summary.page.name} status (Atom)` }],
      },
    },
  };
}

export default async function StatusLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { summary, orgId } = await loadPublic(slug);
  const { page } = summary;
  const calendar = hasFeature(await getEntitlements(orgId), "ical");
  const theme = page.branding.theme;
  return (
    <div id="sv-root" className={`${theme === "dark" ? "dark" : ""}`} style={{ ["--brand" as string]: page.branding.brandColor }}>
      {theme === "system" && (
        <script dangerouslySetInnerHTML={{ __html: `if(matchMedia('(prefers-color-scheme: dark)').matches)document.getElementById('sv-root').classList.add('dark')` }} />
      )}
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="h-1.5" style={{ background: "var(--brand)" }} />
        <header className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 pb-4 pt-10">
          <Link href={`/s/${page.slug}`} className="flex items-center gap-3">
            {page.branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={page.branding.logoUrl} alt={page.name} className="h-9 w-auto max-w-48 object-contain" />
            ) : (
              <span className="text-xl font-semibold tracking-tight">{page.name}</span>
            )}
          </Link>
          <div className="flex items-center gap-2">
            {page.homepageUrl && <a href={page.homepageUrl} className="hidden text-sm text-slate-500 hover:text-slate-900 sm:inline dark:text-slate-400 dark:hover:text-white">Website</a>}
            <Link href={`/s/${page.slug}/subscribe`} className="rounded-lg px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90" style={{ background: "var(--brand)" }}>
              Subscribe to updates
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-5 pb-16">{children}</main>
        <footer className="mx-auto flex max-w-3xl items-center justify-between border-t border-slate-200 px-5 py-6 text-xs text-slate-500 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href={`/s/${page.slug}/history`} className="hover:text-slate-900 dark:hover:text-white">Incident history</Link>
            <a href={`/s/${page.slug}/feed.rss`} className="hover:text-slate-900 dark:hover:text-white">RSS</a>
            <a href={`/s/${page.slug}/feed.atom`} className="hover:text-slate-900 dark:hover:text-white">Atom</a>
            {calendar && <a href={`/s/${page.slug}/calendar.ics`} className="hover:text-slate-900 dark:hover:text-white">Maintenance calendar</a>}
          </div>
          <Link href="/" className="opacity-80 hover:opacity-100">Powered by <Logo className="text-xs" /></Link>
        </footer>
      </div>
    </div>
  );
}
