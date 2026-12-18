import { Timestamp } from "firebase-admin/firestore";
import {
  hasLocations,
  touchedLocations,
  entitlementsFor,
  overallStatus,
  hasFeature,
  activeHost,
  customFrom,
  maskPhone,
  smsText,
  INTEGRATION_FEATURE,
  planRecipients,
  planAllowsPush,
  pushContent,
  formatBytes,
  inlineImageIds,
  richToHtml,
  type AlertRule,
  type Attachment,
  type RichDoc,
  type Audience,
  type AudienceRecord,
  type Component,
  type EventKind,
  type IncidentImpact,
  type Member,
  type Org,
  type Page,
  type Recipient,
  type Subscriber,
  type Team,
} from "@systemvigil/core";
import { firestore } from "./admin";
import { appUrl, getMailer, renderEmail, type EmailMessage } from "./email";
import { activeDevicesFor, dropStaleDevices } from "./devices";
import { getPushSender } from "./push";
import { deliverToIntegrations } from "./integrations";
import { publicPageUrl } from "./feeds";
import { sendSmsToSubscribers, smsConfigured } from "./sms";
import { refs, withId } from "./refs";

export interface NotifyEvent {
  kind: EventKind;
  impact: IncidentImpact;
  componentIds: string[];
  /** Only these locations of the components (for the "Affected" line). */
  locationIds?: string[];
  title: string;
  message: string;
  /** Status label shown as a badge, e.g. "Investigating". */
  badge: string;
  /** Path on the public page, e.g. /incidents/abc. */
  path: string;
  refId: string;
  /** Who to tell. Defaults to subscribers + auto-matched teams. */
  audience?: Audience;
  /** Internal-only incident or maintenance: never reaches subscribers. */
  internal?: boolean;
  /** Dashboard path for team emails, e.g. /dashboard/incidents/abc. */
  dashboardPath?: string;
  /** Rich version of `message`. When set, emails render it instead of the plain text. */
  body?: RichDoc | null;
  attachments?: Attachment[];
  /** Extra line shown after the message (e.g. the maintenance window). */
  footnote?: string;
  /** Maintenance window, for Slack/Teams/webhooks. */
  window?: { start: number; end: number } | null;
}

const HEADINGS: Record<EventKind, string> = {
  "incident.created": "New incident",
  "incident.updated": "Incident update",
  "incident.resolved": "Incident resolved",
  "maintenance.scheduled": "Maintenance scheduled",
  "maintenance.started": "Maintenance started",
  "maintenance.completed": "Maintenance completed",
};

async function pool<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]!);
    }),
  );
}

export const DEFAULT_AUDIENCE: Audience = { subscribers: true, teams: "auto" };

/**
 * Fan a page event out to personal alert rules, teams and confirmed public
 * subscribers, one email per address, plus a push to each signed-in user's
 * phones (personal push rules and team members). POC runs inline; MVP moves
 * the fan-out to Cloud Tasks.
 */
export async function notify(orgId: string, pageId: string, event: NotifyEvent, now = Date.now()): Promise<AudienceRecord & { sent: number; failed: number; pushed: number; integrations: number; texted: number }> {
  const audience = event.audience ?? DEFAULT_AUDIENCE;
  const wantSubs = audience.subscribers && !event.internal;
  const [orgSnap, pageSnap, compsSnap, subsSnap, rulesSnap, membersSnap, teamsSnap] = await Promise.all([
    refs.org(orgId).get(),
    refs.page(orgId, pageId).get(),
    refs.components(orgId, pageId).get(),
    wantSubs ? refs.subscribers(orgId, pageId).where("confirmed", "==", true).get() : null,
    firestore().collectionGroup("alertRules").where("orgId", "==", orgId).get(),
    refs.members(orgId).get(),
    refs.teams(orgId).get(),
  ]);
  const page = withId<Page>(pageSnap);
  const comps = compsSnap.docs.map((d) => withId<Component>(d));
  const compNames = new Map(comps.map((c) => [c.id, c.name]));
  const groupOf = new Map(comps.map((c) => [c.id, c.groupId ?? null]));
  const members = new Map(membersSnap.docs.map((d) => [d.id, d.data() as Member]));

  const plan = planRecipients({
    event: { kind: event.kind, impact: event.impact, componentIds: event.componentIds },
    audience,
    internal: event.internal,
    subscribers: subsSnap ? subsSnap.docs.map((d) => withId<Subscriber>(d)) : [],
    teams: teamsSnap.docs.map((d) => withId<Team>(d)),
    rules: rulesSnap.docs.map((d) => withId<AlertRule>(d)),
    members,
    groupOf,
    now,
  });

  const locNames = event.locationIds?.length
    ? new Map((await refs.locations(orgId, pageId).get()).docs.map((d) => [d.id, String(d.data().name ?? "")]))
    : null;
  const affected = event.componentIds
    .map((id) => {
      const c = comps.find((x) => x.id === id);
      if (!c) return null;
      const where = locNames && hasLocations(c) ? touchedLocations(c, event.locationIds).map((l) => locNames.get(l)).filter(Boolean) : [];
      return where.length ? `${c.name} (${where.join(", ")})` : c.name;
    })
    .filter(Boolean) as string[];
  const host = activeHost(page);
  const pub = (path: string) => publicPageUrl(page.slug, path, host);
  const publicUrl = pub(event.path);
  const dashUrl = appUrl(event.dashboardPath ?? "/dashboard");
  const heading = `${event.internal ? "[Internal] " : ""}${HEADINGS[event.kind]}: ${event.title}`;
  const affectedLine = affected.length ? `Affected: ${affected.join(", ")}` : "";
  const fileUrl = (id: string) => pub(`/files/${id}`);
  const bodyHtml = event.body ? richToHtml(event.body, { mode: "email", fileUrl, linkColor: page.branding.brandColor }) : undefined;
  // With a rich body, `message` is its plain-text twin (used for the text part).
  const lead = [event.body ? "" : event.message, event.footnote ?? ""];
  // Inline images are already in the HTML body; list the other files. The
  // text part has no images, so it links the inline ones after the body.
  const inline = new Set(inlineImageIds(event.body));
  const inlineFiles = (event.attachments ?? []).filter((a) => inline.has(a.id));
  const files = (event.attachments ?? []).filter((a) => !inline.has(a.id)).map((a) => ({ name: a.name, url: fileUrl(a.id), size: formatBytes(a.size) }));
  const bodyText = event.body
    ? [event.message, ...inlineFiles.map((a) => `[Image: ${a.name}] ${fileUrl(a.id)}`)].join("\n\n")
    : undefined;

  const ent = entitlementsFor(orgSnap.data() as Org | undefined, now);
  const subscriberFrom = hasFeature(ent, "customEmailDomain") ? customFrom(page) ?? undefined : undefined;
  const mailingAddress = (orgSnap.data() as Org | undefined)?.mailingAddress ?? "";
  const poweredBy = page.branding.hidePoweredBy && hasFeature(ent, "whiteLabel") ? "" : " Powered by System Vigil.";
  const toMessage = (r: Recipient): EmailMessage => {
    if (r.kind === "subscriber") {
      const unsubscribeUrl = pub(`/unsubscribe?id=${r.subscriberId}&t=${r.subscriberToken}`);
      const { html, text } = renderEmail({
        brandColor: page.branding.brandColor,
        pageName: page.name,
        heading,
        badge: event.badge,
        bodyHtml, bodyText, attachments: files,
        paragraphs: [...lead, affectedLine].filter(Boolean),
        cta: { label: "View status page", url: publicUrl },
        footer: `You're subscribed to ${page.name} status updates.${poweredBy}${mailingAddress ? ` ${mailingAddress}` : ""}`,
        unsubscribeUrl,
      });
      const oneClickUnsubscribeUrl = pub(`/unsubscribe/one-click?id=${r.subscriberId}&t=${r.subscriberToken}`);
      return { to: r.email, subject: `[${page.name}] ${heading}`, html, text, oneClickUnsubscribeUrl, from: subscriberFrom };
    }
    const why = r.kind === "personal" ? `Matched your alert rule "${r.ruleName}".` : `Sent to you as part of the ${r.teamName} team.`;
    const footer = r.kind === "personal"
      ? "Manage your alert rules in System Vigil under My alerts."
      : r.uid
        ? "Mute this team for yourself in System Vigil under Teams."
        : `You're on the ${r.teamName} list in System Vigil. Ask an admin to remove you.`;
    const { html, text } = renderEmail({
      brandColor: page.branding.brandColor,
      pageName: r.kind === "team" ? `${page.name} · ${r.teamName}` : `${page.name} · team alert`,
      heading,
      badge: `${event.badge} · impact ${event.impact}`,
      bodyHtml, bodyText, attachments: files,
      paragraphs: [...lead, affectedLine, why].filter(Boolean),
      // Plain-email team recipients may have no login, so point them at the public page unless the event is internal.
      cta: r.uid || event.internal ? { label: "Open dashboard", url: dashUrl } : { label: "View status page", url: publicUrl },
      footer,
    });
    const tag = r.kind === "team" ? r.teamName : "Alert";
    return { to: r.email, subject: `[${tag}] ${heading}`, html, text };
  };

  const mailer = getMailer();
  const log = firestore().batch();
  const expiresAt = Timestamp.fromMillis(now + 90 * 86_400_000);
  let sent = 0;
  let failed = 0;
  await pool(plan.emails, 8, async (r) => {
    const msg = toMessage(r);
    let status = "sent";
    let error: string | null = null;
    try {
      await mailer.send(msg);
      sent++;
    } catch (e) {
      failed++;
      status = "failed";
      error = e instanceof Error ? e.message : String(e);
    }
    log.set(refs.notifications().doc(), {
      orgId, pageId, kind: event.kind, refId: event.refId, channel: "email",
      audience: r.kind === "subscriber" ? "subscriber" : "team", via: r.kind, teamId: r.teamId ?? null,
      recipientId: r.subscriberId ?? r.uid ?? r.email, to: r.email, status, error, createdAt: now, expiresAt,
    });
  });
  // Text subscribers (Pro+). One short message per number; usage is counted for billing.
  let texted = 0;
  if (plan.sms.length && hasFeature(ent, "sms") && smsConfigured()) {
    const body = smsText({ kind: event.kind, pageName: page.name, title: event.title, status: event.badge, url: publicUrl });
    const r = await sendSmsToSubscribers(orgId, pageId, plan.sms, body, ent.smsIncluded, now).catch((e) => {
      console.error("[notify] sms failed", e);
      return null;
    });
    texted = r?.sent ?? 0;
    for (const x of r?.results ?? []) {
      log.set(refs.notifications().doc(), {
        orgId, pageId, kind: event.kind, refId: event.refId, channel: "sms", audience: "subscriber", via: "subscriber", teamId: null,
        recipientId: x.subscriberId, to: maskPhone(x.phone), status: x.ok ? "sent" : "failed", error: x.error ?? null, createdAt: now, expiresAt,
      });
    }
  }
  const pushed = await sendPush({ orgId, pageId, event, plan, org: orgSnap.data() as Org | undefined, pageName: page.name, affected, now, expiresAt, log });
  await log.commit();
  const hooks = await deliverToIntegrations(orgId, pageId, {
    kind: event.kind, id: event.refId, title: event.title, status: event.badge, impact: event.impact, message: event.message,
    internal: !!event.internal, url: event.internal ? dashUrl : publicUrl,
    page: { name: page.name, url: pub(""), brandColor: page.branding.brandColor, overall: overallStatus(comps.map((c) => c.status)) },
    components: event.componentIds.map((id) => ({ id, name: compNames.get(id) ?? id })),
    at: now, window: event.window ?? null, componentIds: event.componentIds, toSubscribers: wantSubs,
  }, groupOf, (type) => hasFeature(ent, INTEGRATION_FEATURE[type]), now).catch((e) => {
    console.error("[notify] integrations failed", e);
    return { delivered: 0, failed: 0 };
  });
  return {
    integrations: hooks.delivered,
    subscribers: wantSubs,
    teams: audience.teams,
    notifiedTeams: plan.teamNames,
    recipientCount: plan.emails.length,
    sent,
    failed,
    pushed,
    texted,
  };
}

/** Send the push part of an event and add it to the delivery log. Returns phones reached. */
async function sendPush(a: {
  orgId: string;
  pageId: string;
  event: NotifyEvent;
  plan: ReturnType<typeof planRecipients>;
  org: Org | undefined;
  pageName: string;
  affected: string[];
  now: number;
  expiresAt: Timestamp;
  log: FirebaseFirestore.WriteBatch;
}): Promise<number> {
  const { orgId, pageId, event, plan, now, expiresAt, log } = a;
  if (!plan.push.length || !planAllowsPush(a.org)) return 0;
  const devices = await activeDevicesFor(plan.push.map((p) => p.uid));
  const content = pushContent({
    kind: event.kind,
    impact: event.impact,
    title: event.title,
    message: event.message,
    pageName: a.pageName,
    internal: event.internal,
    affected: a.affected,
    ref: { orgId, pageId, refId: event.refId },
  });
  const targets = plan.push.flatMap((p) => (devices.get(p.uid) ?? []).map((d) => ({ p, d })));
  const byUser = new Map<string, { ok: number; errors: string[] }>();
  const stale: { uid: string; deviceId: string }[] = [];
  if (targets.length) {
    let results: { ok: boolean; error?: string; stale?: boolean }[];
    try {
      results = (await getPushSender().send(targets.map((t) => t.d.token), content)).results;
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      results = targets.map(() => ({ ok: false, error }));
    }
    targets.forEach(({ p, d }, i) => {
      const r = results[i] ?? { ok: false, error: "no result" };
      const u = byUser.get(p.uid) ?? { ok: 0, errors: [] };
      if (r.ok) u.ok++;
      else u.errors.push(r.error ?? "failed");
      if (r.stale) stale.push({ uid: p.uid, deviceId: d.id });
      byUser.set(p.uid, u);
    });
  }
  if (stale.length) await dropStaleDevices(stale).catch(() => undefined);
  let pushed = 0;
  for (const p of plan.push) {
    const u = byUser.get(p.uid);
    pushed += u?.ok ?? 0;
    // One log row per person: "no_device" means they qualified but have no phone with push on.
    const status = !u ? "no_device" : u.ok ? "sent" : "failed";
    log.set(refs.notifications().doc(), {
      orgId, pageId, kind: event.kind, refId: event.refId, channel: "push", audience: "team", via: p.via, teamId: p.teamId ?? null,
      recipientId: p.uid, devices: u ? u.ok + u.errors.length : 0, status, error: u?.errors[0] ?? null, createdAt: now, expiresAt,
    });
  }
  return pushed;
}

/** The part of a notify() result that's stored on the update. */
export function audienceRecord(r: Awaited<ReturnType<typeof notify>>): AudienceRecord {
  return { subscribers: r.subscribers, teams: r.teams, notifiedTeams: r.notifiedTeams, recipientCount: r.recipientCount, ...(r.texted ? { texted: r.texted } : {}) };
}
