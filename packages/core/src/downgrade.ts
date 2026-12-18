/**
 * What happens to things an org already set up when its plan shrinks
 * (a downgrade, a cancelled subscription, or a trial ending).
 *
 * Nothing is deleted. Extras over a limit pause (the oldest ones keep
 * running), and paid features stop taking effect until the org upgrades.
 */
import { FEATURE_LABELS, LIMIT_LABELS, cheapestPlanWith, formatLimit, hasFeature, type Entitlements, type Feature, type LimitKey } from "./plans";

/** A check never runs faster than the plan allows. */
export function effectiveIntervalSeconds(e: Pick<Entitlements, "minCheckIntervalSeconds">, seconds: number): number {
  return Math.max(seconds, e.minCheckIntervalSeconds);
}

/** Ids of the items that stay active under a cap: the oldest first. */
export function activeUnderCap<T extends { id: string; createdAt: number }>(items: T[], cap: number): Set<string> {
  if (cap === Number.POSITIVE_INFINITY) return new Set(items.map((i) => i.id));
  return new Set([...items].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id)).slice(0, Math.max(0, cap)).map((i) => i.id));
}

/** Paid things an org has set up, for spotting what its plan no longer covers. */
export interface PlanState {
  usage: Record<LimitKey, number>;
  /** Monitors set faster than the plan's fastest interval. */
  fastMonitors: number;
  customDomains: number;
  privatePages: number;
  whiteLabelPages: number;
  customCssPages: number;
  customCodePages: number;
  customEmailDomains: number;
  ssoEnabled: boolean;
  smsSubscribers: number;
  integrations: Partial<Record<Feature, number>>;
  externalSources: number;
  locationMapPages: number;
}

export interface PlanGap {
  /** A limit key or a feature. */
  key: LimitKey | Feature | "checkInterval";
  /** What the org sees, one sentence. */
  text: string;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Everything the org set up that its current plan doesn't cover, and what happens to it. */
export function planGaps(e: Entitlements, st: PlanState): PlanGap[] {
  const out: PlanGap[] = [];
  const over = (k: LimitKey, effect: string) => {
    const max = e.limits[k];
    if (st.usage[k] > max) {
      const l = LIMIT_LABELS[k];
      out.push({ key: k, text: `You have ${plural(st.usage[k], l.one, l.many)}; ${e.name} includes ${formatLimit(max)}. ${effect}` });
    }
  };
  over("monitors", "The oldest ones keep running and the rest are paused.");
  over("metrics", "The first ones still show on your status page and the rest are hidden.");
  over("subscribers", "Everyone still gets updates, but new people can't subscribe.");
  over("members", "Everyone keeps access, but you can't invite anyone new.");
  over("pages", "Every page stays up, but you can't add another.");
  if (st.fastMonitors) {
    out.push({ key: "checkInterval", text: `${plural(st.fastMonitors, "uptime check is", "uptime checks are")} set faster than ${e.name} allows, so they run every ${e.minCheckIntervalSeconds} seconds.` });
  }
  const lacks = (f: Feature, n: number | boolean, text: string) => {
    if (n && !hasFeature(e, f)) out.push({ key: f, text: `${text} (${FEATURE_LABELS[f]} is on ${cheapestPlanWith(f).name}.)` });
  };
  lacks("customDomain", st.customDomains, "Your custom domain now forwards visitors to your page's System Vigil address.");
  lacks("privateMode", st.privatePages, "Private pages stay private. You can switch them to public, but not change who has access.");
  lacks("sso", st.ssoEnabled, "Single sign-on is off. Team members sign in with Google or a password.");
  lacks("whiteLabel", st.whiteLabelPages, "\"Powered by System Vigil\" shows again on your page and emails.");
  lacks("customCss", st.customCssPages, "Your custom CSS isn't applied.");
  lacks("customHtml", st.customCodePages, "Your custom header, footer, head tags and JavaScript aren't added to the page.");
  lacks("customEmailDomain", st.customEmailDomains, "Subscriber emails come from System Vigil's address instead of your domain.");
  lacks("sms", st.smsSubscribers, `${plural(st.smsSubscribers, "text subscriber doesn't", "text subscribers don't")} get texts.`);
  lacks("externalMonitoring", st.externalSources, "Third-party services you follow aren't checked.");
  lacks("locationMap", st.locationMapPages, "The location map is hidden on your page.");
  for (const [f, n] of Object.entries(st.integrations) as [Feature, number][]) {
    lacks(f, n, `${plural(n, "connection doesn't", "connections don't")} get updates.`);
  }
  return out;
}
