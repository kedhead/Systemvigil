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
  SMS_OVERAGE_CENTS,
  type LimitKey,
  YEARLY_MONTHS,
  type Org,
  planGaps,
} from "@systemvigil/core";
import { billingEnabled, getEntitlements, getPlanState, getUsage, refs, smsSentThisMonth } from "@systemvigil/db";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { openPortal, startCheckout } from "./actions";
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

function PortalButton({ children, primary }: { children: React.ReactNode; primary?: boolean }) {
  return (
    <ActionForm action={openPortal}>
      <SubmitButton className={`${primary ? "btn-primary" : "btn btn-secondary"} w-full`} pendingText="Opening…">{children}</SubmitButton>
    </ActionForm>
  );
}

const fmtDay = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

export default async function Page({ searchParams }: { searchParams: Promise<{ interval?: string; checkout?: string }> }) {
  const s = await requireSession();
  const sp = await searchParams;
  const yearly = sp.interval === "year";
  const [plan, usage, orgSnap, texts, state] = await Promise.all([getEntitlements(s.orgId), getUsage(s.orgId), refs.org(s.orgId).get(), smsSentThisMonth(s.orgId), getPlanState(s.orgId)]);
  const gaps = planGaps(plan, state);
  const org = orgSnap.data() as Org;
  const billing = billingEnabled();
  const owner = s.role === "owner";
  const subscribed = !!org.stripeSubscriptionId;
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
          {subscribed && org.currentPeriodEnd && (
            <p className="text-sm text-slate-600">
              {org.cancelAtPeriodEnd ? `Cancelled. Stays on ${plan.name} until ${fmtDay(org.currentPeriodEnd)}, then moves to Free.` : `Billed ${org.billingInterval === "year" ? "yearly" : "monthly"}. Renews ${fmtDay(org.currentPeriodEnd)}.`}
            </p>
          )}
        </div>
        {sp.checkout === "success" && <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Thanks! Your plan updates as soon as Stripe confirms the payment, usually within a few seconds. Refresh if it hasn&apos;t yet.</p>}
        {org.subscriptionStatus === "past_due" && <p className="mt-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-800">Your last payment didn&apos;t go through. Stripe will retry; update your card under Manage billing to keep your plan.</p>}
        {subscribed && owner && billing && <div className="mt-4 max-w-56"><PortalButton>Manage billing</PortalButton></div>}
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
        {(plan.smsIncluded > 0 || texts > 0) && (
          <div className="mt-5 max-w-md">
            <div className="flex justify-between text-sm">
              <span className="text-slate-600">Text messages this month</span>
              <span className="font-medium">{texts.toLocaleString("en-US")} / {plan.smsIncluded.toLocaleString("en-US")} included</span>
            </div>
            <Meter used={Math.min(texts, plan.smsIncluded)} max={plan.smsIncluded} />
            <p className="hint mt-1">
              {texts > plan.smsIncluded
                ? `${(texts - plan.smsIncluded).toLocaleString("en-US")} extra so far, billed at ${SMS_OVERAGE_CENTS}¢ each early next month.`
                : subscribed
                  ? `Texts beyond that cost ${SMS_OVERAGE_CENTS}¢ each, billed early next month. Sign-up codes count too.`
                  : "Sign-up codes count too. Texting pauses at the included amount until you subscribe; after that, extra texts are 3¢ each."}
            </p>
          </div>
        )}
        <p className="hint mt-4">Uptime checks can run as often as every {fmtSeconds(plan.minCheckIntervalSeconds)}. Subscribers count once they confirm. Pending invitations take a seat until they expire.</p>
      </section>

      {gaps.length > 0 && (
        <section className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
          <h2 className="font-semibold">Not covered by your {plan.name} plan</h2>
          <p className="mt-1 text-sm text-amber-900">You set these up on a bigger plan. Nothing was deleted: upgrade and they work again right away.</p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
            {gaps.map((g) => <li key={g.key}>{g.text}</li>)}
          </ul>
        </section>
      )}

      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Plans</h2>
        <div className="flex rounded-full bg-white p-1 text-sm ring-1 ring-slate-200">
          <a href="/dashboard/plan" className={`rounded-full px-3 py-1 ${!yearly ? "bg-indigo-600 text-white" : "text-slate-600"}`}>Monthly</a>
          <a href="/dashboard/plan?interval=year" className={`rounded-full px-3 py-1 ${yearly ? "bg-indigo-600 text-white" : "text-slate-600"}`}>Yearly · 2 months free</a>
        </div>
      </div>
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
              <div className="mt-1 text-3xl font-semibold">
                ${yearly ? (p.priceMonthly * YEARLY_MONTHS).toLocaleString("en-US") : p.priceMonthly}
                <span className="text-sm font-normal text-slate-500">{yearly ? "/yr" : "/mo"}</span>
              </div>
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
                {plan.basePlan === "poc" || (isCurrent && !plan.trialing) ? null : !billing ? (
                  id !== "free" && <button type="button" className="btn btn-secondary w-full disabled:opacity-60" disabled title="Online billing opens soon">Upgrade to {p.name}</button>
                ) : !owner ? (
                  id !== "free" && <p className="text-center text-xs text-slate-500">Ask an owner to upgrade.</p>
                ) : subscribed ? (
                  <PortalButton>{id === "free" ? "Cancel subscription" : `Switch to ${p.name}`}</PortalButton>
                ) : id !== "free" ? (
                  <ActionForm action={startCheckout}>
                    <input type="hidden" name="plan" value={id} />
                    <input type="hidden" name="interval" value={yearly ? "year" : "month"} />
                    <SubmitButton className={`${isCurrent ? "btn-primary" : "btn btn-secondary"} w-full`} pendingText="Opening checkout…">
                      {isCurrent ? `Keep ${p.name} after the trial` : `Choose ${p.name}`}
                    </SubmitButton>
                  </ActionForm>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
      <p className="hint mt-3">
        {billing
          ? "Payments are handled by Stripe. Need to pay by invoice or purchase order on an annual Business plan? Contact us and we'll set it up."
          : "Online billing opens soon. Until then, plan changes are made by the System Vigil team."}
      </p>
    </>
  );
}
