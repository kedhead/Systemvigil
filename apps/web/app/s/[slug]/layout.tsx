import Link from "next/link";
import type { Metadata } from "next";
import { cssProblem, hasFeature } from "@systemvigil/core";
import { headers } from "next/headers";
import Script from "next/script";
import { getEntitlements, parseHeadTags, sanitizeCustomHtml } from "@systemvigil/db";
import { loadPublic } from "@/lib/public";
import { Logo } from "@/components/status";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { summary } = await loadPublic(slug);
  return {
    title: { absolute: `${summary.page.name} status` },
    description: `Live status, incidents and maintenance for ${summary.page.name}.`,
    ...(summary.page.private ? { robots: { index: false, follow: false } } : {}),
    alternates: summary.page.private ? undefined : {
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
  const plan = await getEntitlements(orgId);
  const calendar = hasFeature(plan, "ical");
  const theme = page.branding.theme;
  const poweredBy = !(page.branding.hidePoweredBy && hasFeature(plan, "whiteLabel"));
  const headerHtml = hasFeature(plan, "customHtml") ? sanitizeCustomHtml(page.branding.customHeaderHtml) : "";
  const footerHtml = hasFeature(plan, "customHtml") ? sanitizeCustomHtml(page.branding.customFooterHtml) : "";
  const headTags = hasFeature(plan, "customHeaders") ? parseHeadTags(page.branding.customHeadTags).tags : [];
  // Custom JavaScript runs only on the customer's own domain: a separate origin
  // from the dashboard and from every other customer's page.
  const h = await headers();
  const reqHost = (h.get("x-forwarded-host") ?? h.get("host") ?? "").split(",")[0]!.trim().split(":")[0]!.toLowerCase();
  const js = hasFeature(plan, "customJs") && page.branding.customJs && page.host && reqHost === page.host ? page.branding.customJs : null;
  const css = hasFeature(plan, "customCss") && page.branding.customCss && !cssProblem(page.branding.customCss) ? page.branding.customCss : null;
  return (
    <div id="sv-root" className={`${theme === "dark" ? "dark" : ""}`} style={{ ["--brand" as string]: page.branding.brandColor }}>
      {theme === "system" && (
        <script dangerouslySetInnerHTML={{ __html: `if(matchMedia('(prefers-color-scheme: dark)').matches)document.getElementById('sv-root').classList.add('dark')` }} />
      )}
      {/* Checked by cssProblem(): no "<", imports, scripts or non-https urls. */}
      {css && <style data-sv-custom-css dangerouslySetInnerHTML={{ __html: css }} />}
      {/* React hoists these into <head>. Only meta/link tags that parseHeadTags() kept. */}
      {headTags.map((t, i) => (t.tag === "meta" ? <meta key={i} {...t.attrs} /> : <link key={i} {...t.attrs} />))}
      {js && <Script id="sv-custom-js" strategy="afterInteractive">{js}</Script>}
      <div className="sv-page min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <div className="h-1.5" style={{ background: "var(--brand)" }} />
        {/* Sanitized by sanitizeCustomHtml(): markup only. */}
        {headerHtml && <div className="sv-custom-header" dangerouslySetInnerHTML={{ __html: headerHtml }} />}
        <header className="sv-header mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 pb-4 pt-10">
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
            <Link href={`/s/${page.slug}/subscribe`} className="sv-subscribe rounded-lg px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90" style={{ background: "var(--brand)" }}>
              Subscribe to updates
            </Link>
          </div>
        </header>
        <main className="sv-main mx-auto max-w-3xl px-5 pb-16">{children}</main>
        <footer className="sv-footer mx-auto flex max-w-3xl items-center justify-between border-t border-slate-200 px-5 py-6 text-xs text-slate-500 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href={`/s/${page.slug}/history`} className="hover:text-slate-900 dark:hover:text-white">Incident history</Link>
            {!page.private && (
              <>
                <a href={`/s/${page.slug}/feed.rss`} className="hover:text-slate-900 dark:hover:text-white">RSS</a>
                <a href={`/s/${page.slug}/feed.atom`} className="hover:text-slate-900 dark:hover:text-white">Atom</a>
                {calendar && <a href={`/s/${page.slug}/calendar.ics`} className="hover:text-slate-900 dark:hover:text-white">Maintenance calendar</a>}
              </>
            )}
          </div>
          {poweredBy && <a href={process.env.APP_URL ?? "/"} className="opacity-80 hover:opacity-100">Powered by <Logo className="text-xs" /></a>}
        </footer>
        {footerHtml && <div className="sv-custom-footer" dangerouslySetInnerHTML={{ __html: footerHtml }} />}
      </div>
    </div>
  );
}
