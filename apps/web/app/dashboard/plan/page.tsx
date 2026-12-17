import {
  LIMIT_KEYS,
  LIMIT_LABELS,
  PLANS,
  PLAN_IDS,
  FEATURE_LABELS,
  LIVE_FEATURES,
  featuresAddedBy,
  fmtSeconds,
  formatLimit,
  type LimitKey,
} from "@systemvigil/core";
import { getEntitlements, getUsage } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Plan & usage" };

const SHOWN: LimitKey[] = ["subscribers", "members", "monitors", "pages", "metrics"];

function Meter({ used, max }: { used: number; max: number }) {
  const unlimited = max === Number.POSITIVE_INFINITY;
  const pct = unlimited ? 0 : max === 0 ? 100 : Math.min(100, Math.round((used / max) * 100));
  const tone = pct >= 100 ? "bg-rose-500" : pct >= 80 ? "bg-amber-500" : "bg-indigo-500";
  return (
    <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      {!unlimited && <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />}
    </div>
  );
}

export default async function Page() {
  const s = await requireSession();
  const [plan, usage] = await Promise.all([getEntitlements(s.orgId), getUsage(s.orgId)]);
  const daysLeft = plan.trialEndsAt ? Math.max(0, Math.ceil((plan.trialEndsAt - Date.now()) / 86_400_000)) : 0;
  const current = plan.basePlan === "poc" ? null : plan.trialing ? plan.id : plan.basePlan;

  return (
    <>
      <PageHeader title="Plan & usage" description="What your plan includes and how much of it you're using." />

      <section className="card mb-6 p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <div className="text-sm text-slate-500">Current plan</div>
            <div className="text-2xl font-semibold">{plan.name}{plan.trialing && <span className="ml-2 align-middle text-sm font-medium text-indigo-600">trial</span>}</div>
          </div>
          {plan.trialing && (
            <p className="text-sm text-slate-600">
              {daysLeft} day{daysLeft === 1 ? "" : "s"} left in your {plan.name} trial. After that you move to {PLANS[plan.basePlan as keyof typeof PLANS]?.name ?? "Free"} unless you upgrade.
            </p>
          )}
          {plan.basePlan === "poc" && <p className="text-sm text-slate-600">Internal account: every feature, no limits.</p>}
        </div>
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {SHOWN.map((k) => (
            <div key={k}>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">{LIMIT_LABELS[k].many.charAt(0).toUpperCase() + LIMIT_LABELS[k].many.slice(1)}</span>
                <span className="font-medium">{usage[k].toLocaleString("en-US")} / {formatLimit(plan.limits[k])}</span>
              </div>
              <Meter used={usage[k]} max={plan.limits[k]} />
            </div>
          ))}
        </div>
        <p className="hint mt-4">Uptime checks can run as often as every {fmtSeconds(plan.minCheckIntervalSeconds)}. Subscribers count once they confirm. Pending invitations take a seat until they expire.</p>
      </section>

      <h2 className="mb-3 font-semibold">Plans</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {PLAN_IDS.map((id, i) => {
          const p = PLANS[id];
          const isCurrent = current === id;
          return (
            <section key={id} className={`card flex flex-col p-5 ${isCurrent ? "ring-2 ring-indigo-500" : ""}`}>
              <div className="flex items-baseline justify-between">
                <h3 className="font-semibold">{p.name}</h3>
                {isCurrent && <span className="text-xs font-medium text-indigo-600">{plan.trialing ? "Trial" : "Current"}</span>}
              </div>
              <div className="mt-1 text-3xl font-semibold">${p.priceMonthly}<span className="text-sm font-normal text-slate-500">/mo</span></div>
              <p className="mt-1 text-sm text-slate-500">{p.blurb}</p>
              <ul className="mt-4 space-y-1 text-sm">
                {LIMIT_KEYS.filter((k) => p.limits[k] > 0).map((k) => (
                  <li key={k}>{formatLimit(p.limits[k])} {p.limits[k] === 1 ? LIMIT_LABELS[k].one : LIMIT_LABELS[k].many}</li>
                ))}
                <li>Checks every {fmtSeconds(p.minCheckIntervalSeconds)}</li>
                {p.smsIncluded > 0 && <li>{p.smsIncluded} SMS a month included</li>}
              </ul>
              <div className="mt-4 border-t border-slate-100 pt-3 text-sm">
                {i > 0 && <div className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-400">Everything in {PLANS[PLAN_IDS[i - 1]!].name}, plus</div>}
                <ul className="space-y-1">
                  {featuresAddedBy(id).map((f) => (
                    <li key={f}>
                      ✓ {FEATURE_LABELS[f]}
                      {!LIVE_FEATURES.has(f) && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-slate-500">soon</span>}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-auto pt-5">
                {!isCurrent && !(plan.trialing && id === "free") && (
                  <button type="button" className="btn btn-secondary w-full disabled:opacity-60" disabled title="Online billing opens soon">
                    {id === "free" ? "Downgrade" : `Upgrade to ${p.name}`}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <p className="hint mt-3">Online billing opens soon. Until then, plan changes are made by the System Vigil team.</p>
    </>
  );
}
