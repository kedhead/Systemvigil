import Link from "next/link";
import { Logo } from "@/components/status";

const FEATURES = [
  ["Beautiful status pages", "Components, groups, 90-day uptime bars, light and dark themes, your brand colors."],
  ["Built-in uptime checks", "HTTP checks flip component status and open incidents for you, then resolve them when things recover."],
  ["Incidents and maintenance", "Post updates in seconds. Schedule maintenance that starts and ends on its own."],
  ["Alerts your way", "Each teammate picks components, severities, channels and quiet hours. Email now, push with the mobile app."],
  ["Subscriber emails", "Double opt-in subscriptions with per-component preferences and one-click unsubscribe."],
  ["Status API", "A public JSON endpoint for every page, ready for widgets and integrations."],
];

export default function Home() {
  return (
    <div className="min-h-screen bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-lg" />
        <nav className="flex items-center gap-3">
          <Link href="/login" className="text-sm font-medium text-slate-600 hover:text-slate-900">Sign in</Link>
          <Link href="/signup" className="btn-primary">Start free</Link>
        </nav>
      </header>
      <section className="relative overflow-hidden">
        <div className="absolute inset-x-0 top-0 -z-10 h-[520px] bg-gradient-to-b from-indigo-50 via-white to-white" />
        <div className="mx-auto max-w-3xl px-6 pb-20 pt-20 text-center">
          <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-semibold text-indigo-700">Status pages, monitoring and alerts in one place</span>
          <h1 className="mt-6 text-5xl font-semibold tracking-tight text-slate-900 sm:text-6xl">Keep your customers in the loop, automatically.</h1>
          <p className="mx-auto mt-6 max-w-xl text-lg text-slate-600">System Vigil watches your services, updates your status page when something breaks, and tells the right people in the way they prefer.</p>
          <div className="mt-9 flex justify-center gap-3">
            <Link href="/signup" className="btn-primary !px-5 !py-2.5 !text-base">Create your status page</Link>
          </div>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-5 px-6 pb-24 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map(([t, d]) => (
          <div key={t} className="rounded-2xl border border-slate-200 p-6">
            <h3 className="font-semibold">{t}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{d}</p>
          </div>
        ))}
      </section>
      <footer className="border-t border-slate-100 py-8 text-center text-xs text-slate-400">© {new Date().getFullYear()} System Vigil</footer>
    </div>
  );
}
