/**
 * Plans and what each one includes. This table is the single source of truth:
 * the dashboard, the API and the worker all ask it, and pricing pages read it.
 *
 * Tiers line up with status.io: Starter ~ Basic, Pro ~ Standard, Business ~ Plus.
 */

export const PLAN_IDS = ["free", "starter", "pro", "business"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

/** "poc" = orgs made before plans existed (our own). Treated as unlimited. */
export type StoredPlan = PlanId | "poc";

export const FEATURES = [
  // Basic parity
  "statusAutomation",
  "containers",
  "statusBadge",
  "statsWidget",
  "rss",
  "emailNotifications",
  "webhookNotifications",
  "xBroadcast",
  "externalMonitoring",
  "developerApi",
  "push",
  "slack",
  "msTeams",
  "customDomain",
  // Standard parity
  "locationMap",
  "ical",
  "sms",
  "customEmailDomain",
  "whiteLabel",
  "customCss",
  // Plus parity
  "customHtml",
  "customJs",
  "customHeaders",
  "privateMode",
  "sso",
  "auditTrail",
  "complianceTools",
  "customTls",
  "poInvoicing",
] as const;
export type Feature = (typeof FEATURES)[number];

export const LIMIT_KEYS = ["pages", "subscribers", "members", "metrics", "monitors"] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export interface PlanDef {
  id: PlanId;
  name: string;
  /** USD per month, billed monthly. */
  priceMonthly: number;
  blurb: string;
  limits: Record<LimitKey, number>;
  /** Fastest uptime check allowed, in seconds. */
  minCheckIntervalSeconds: number;
  /** SMS messages included per month (more are metered). */
  smsIncluded: number;
  features: readonly Feature[];
}

const BASIC: Feature[] = [
  "statusAutomation", "containers", "statusBadge", "statsWidget", "rss",
  "emailNotifications", "webhookNotifications", "developerApi", "push",
];
const STARTER: Feature[] = [...BASIC, "xBroadcast", "externalMonitoring", "slack", "msTeams", "customDomain"];
const PRO: Feature[] = [...STARTER, "locationMap", "ical", "sms", "customEmailDomain", "whiteLabel", "customCss"];
const BUSINESS: Feature[] = [
  ...PRO, "customHtml", "customJs", "customHeaders", "privateMode", "sso", "auditTrail", "complianceTools", "customTls", "poInvoicing",
];

export const UNLIMITED = Number.POSITIVE_INFINITY;

export const PLANS: Record<PlanId, PlanDef> = {
  free: {
    id: "free", name: "Free", priceMonthly: 0, blurb: "A status page for side projects.",
    limits: { pages: 1, subscribers: 100, members: 2, metrics: 0, monitors: 3 },
    minCheckIntervalSeconds: 300, smsIncluded: 0, features: BASIC,
  },
  starter: {
    id: "starter", name: "Starter", priceMonthly: 29, blurb: "Everything a small team needs, with Slack and Teams.",
    limits: { pages: 1, subscribers: 1000, members: 5, metrics: 5, monitors: 10 },
    minCheckIntervalSeconds: 60, smsIncluded: 0, features: STARTER,
  },
  pro: {
    id: "pro", name: "Pro", priceMonthly: 79, blurb: "Your brand, your domain, SMS and calendars.",
    limits: { pages: 3, subscribers: 5000, members: 20, metrics: 20, monitors: 50 },
    minCheckIntervalSeconds: 60, smsIncluded: 100, features: PRO,
  },
  business: {
    id: "business", name: "Business", priceMonthly: 199, blurb: "SSO, private pages, audit trail and invoicing.",
    limits: { pages: 10, subscribers: 25000, members: UNLIMITED, metrics: 50, monitors: 200 },
    minCheckIntervalSeconds: 30, smsIncluded: 500, features: BUSINESS,
  },
};

/** Our own orgs from before plans existed: everything, no caps. */
const POC_PLAN: PlanDef = {
  ...PLANS.business,
  name: "Internal",
  limits: { pages: UNLIMITED, subscribers: UNLIMITED, members: UNLIMITED, metrics: UNLIMITED, monitors: UNLIMITED },
};

export const TRIAL_DAYS = 14;
export const TRIAL_PLAN: PlanId = "pro";

export interface OrgPlanFields {
  plan: StoredPlan;
  /** While now < trialEndsAt the org gets trialPlan instead of plan. */
  trialPlan?: PlanId | null;
  trialEndsAt?: number | null;
}

export interface Entitlements extends PlanDef {
  /** The plan the org pays for (or free). */
  basePlan: StoredPlan;
  trialing: boolean;
  trialEndsAt: number | null;
}

export function entitlementsFor(org: OrgPlanFields | undefined | null, now = Date.now()): Entitlements {
  const base: StoredPlan = org?.plan ?? "free";
  const trialing = !!(org?.trialPlan && org.trialEndsAt && now < org.trialEndsAt);
  const effective: StoredPlan = trialing ? org!.trialPlan! : base;
  const def = effective === "poc" ? POC_PLAN : (PLANS[effective] ?? PLANS.free);
  return { ...def, basePlan: base, trialing, trialEndsAt: trialing ? org!.trialEndsAt! : null };
}

export function hasFeature(e: Pick<PlanDef, "features">, f: Feature): boolean {
  return e.features.includes(f);
}

/** The cheapest plan that includes a feature, for "Upgrade to X" hints. */
export function cheapestPlanWith(f: Feature): PlanDef {
  return PLAN_IDS.map((id) => PLANS[id]).find((p) => p.features.includes(f)) ?? PLANS.business;
}

export const LIMIT_LABELS: Record<LimitKey, { one: string; many: string }> = {
  pages: { one: "status page", many: "status pages" },
  subscribers: { one: "subscriber", many: "subscribers" },
  members: { one: "team member", many: "team members" },
  metrics: { one: "metric", many: "metrics" },
  monitors: { one: "uptime check", many: "uptime checks" },
};

export function formatLimit(n: number): string {
  return n === UNLIMITED ? "Unlimited" : n.toLocaleString("en-US");
}

export class PlanLimitError extends Error {
  constructor(message: string, readonly key: LimitKey | Feature) {
    super(message);
    this.name = "PlanLimitError";
  }
}

/** Throws a friendly error if adding `adding` more would go past the plan's cap. */
export function assertWithinLimit(e: Entitlements, key: LimitKey, current: number, adding = 1): void {
  const max = e.limits[key];
  if (current + adding <= max) return;
  const label = LIMIT_LABELS[key];
  const next = PLAN_IDS.map((id) => PLANS[id]).find((p) => p.limits[key] > max);
  const hint = next ? ` Upgrade to ${next.name} for ${formatLimit(next.limits[key])}.` : "";
  throw new PlanLimitError(
    max === 0
      ? `Your ${e.name} plan doesn't include ${label.many}.${hint}`
      : `Your ${e.name} plan includes ${formatLimit(max)} ${max === 1 ? label.one : label.many}, and you've used them all.${hint}`,
    key,
  );
}

export function assertFeature(e: Entitlements, f: Feature, what: string): void {
  if (hasFeature(e, f)) return;
  throw new PlanLimitError(`${what} is part of the ${cheapestPlanWith(f).name} plan.`, f);
}

export function assertCheckInterval(e: Entitlements, seconds: number): void {
  if (seconds >= e.minCheckIntervalSeconds) return;
  const faster = PLAN_IDS.map((id) => PLANS[id]).find((p) => p.minCheckIntervalSeconds <= seconds);
  throw new PlanLimitError(
    `Your ${e.name} plan checks at most every ${fmtSeconds(e.minCheckIntervalSeconds)}.${faster ? ` ${faster.name} allows every ${fmtSeconds(seconds)}.` : ""}`,
    "monitors",
  );
}

export function fmtSeconds(s: number): string {
  if (s < 60) return `${s} seconds`;
  const m = Math.round(s / 60);
  return m === 1 ? "minute" : `${m} minutes`;
}

/** Human list of what a plan adds over the one below it (for the pricing table). */
export const FEATURE_LABELS: Record<Feature, string> = {
  statusAutomation: "Status automation",
  containers: "Containers (locations)",
  statusBadge: "Status badge",
  statsWidget: "Stats widget",
  rss: "RSS and Atom feeds",
  emailNotifications: "Email notifications",
  webhookNotifications: "Webhook notifications",
  xBroadcast: "X (Twitter) broadcast",
  externalMonitoring: "Third-party service monitoring",
  developerApi: "Developer API",
  push: "Mobile app with push alerts",
  slack: "Slack",
  msTeams: "Microsoft Teams",
  customDomain: "Custom domain with SSL",
  locationMap: "Location map",
  ical: "iCalendar feed",
  sms: "SMS notifications",
  customEmailDomain: "Custom email sending domain",
  whiteLabel: "White-label (no \u201cPowered by\u201d)",
  customCss: "Custom CSS",
  customHtml: "Custom HTML",
  customJs: "Custom JavaScript",
  customHeaders: "Custom web headers",
  privateMode: "Private pages (unlimited viewers)",
  sso: "Team SSO (SAML / OIDC)",
  auditTrail: "Audit trail",
  complianceTools: "Subscriber compliance tools",
  customTls: "Custom TLS certificate",
  poInvoicing: "PO invoicing",
};

/**
 * Features that work today. The rest show as "soon" on the Plan page; add each
 * one here in the PR that ships it.
 */
export const LIVE_FEATURES: ReadonlySet<Feature> = new Set<Feature>(["statusAutomation", "emailNotifications", "push", "auditTrail", "poInvoicing", "rss", "ical", "statusBadge", "statsWidget", "webhookNotifications", "slack", "msTeams", "developerApi", "containers", "locationMap", "externalMonitoring", "xBroadcast", "customDomain", "whiteLabel", "customCss", "customEmailDomain", "sms", "privateMode", "sso", "customHtml", "customJs", "customHeaders", "complianceTools"]);

export function featuresAddedBy(id: PlanId): Feature[] {
  const i = PLAN_IDS.indexOf(id);
  const prev = i > 0 ? new Set(PLANS[PLAN_IDS[i - 1]!].features) : new Set<Feature>();
  return PLANS[id].features.filter((f) => !prev.has(f));
}
