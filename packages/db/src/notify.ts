import { Timestamp } from "firebase-admin/firestore";
import {
  planRecipients,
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
  type Page,
  type Recipient,
  type Subscriber,
  type Team,
} from "@systemvigil/core";
import { firestore } from "./admin";
import { appUrl, getMailer, renderEmail, type EmailMessage } from "./email";
import { refs, withId } from "./refs";

export interface NotifyEvent {
  kind: EventKind;
  impact: IncidentImpact;
  componentIds: string[];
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
 * subscribers, one email per address. Push (FCM) is logged as pending until
 * the mobile app lands. POC runs inline; MVP moves the fan-out to Cloud Tasks.
 */
export async function notify(orgId: string, pageId: string, event: NotifyEvent, now = Date.now()): Promise<AudienceRecord & { sent: number; failed: number; pushPending: number }> {
  const audience = event.audience ?? DEFAULT_AUDIENCE;
  const wantSubs = audience.subscribers && !event.internal;
  const [pageSnap, compsSnap, subsSnap, rulesSnap, membersSnap, teamsSnap] = await Promise.all([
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

  const affected = event.componentIds.map((id) => compNames.get(id)).filter(Boolean) as string[];
  const publicUrl = appUrl(`/s/${page.slug}${event.path}`);
  const dashUrl = appUrl(event.dashboardPath ?? "/dashboard");
  const heading = `${event.internal ? "[Internal] " : ""}${HEADINGS[event.kind]}: ${event.title}`;
  const affectedLine = affected.length ? `Affected: ${affected.join(", ")}` : "";
  const fileUrl = (id: string) => appUrl(`/s/${page.slug}/files/${id}`);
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

  const toMessage = (r: Recipient): EmailMessage => {
    if (r.kind === "subscriber") {
      const unsubscribeUrl = appUrl(`/s/${page.slug}/unsubscribe?id=${r.subscriberId}&t=${r.subscriberToken}`);
      const { html, text } = renderEmail({
        brandColor: page.branding.brandColor,
        pageName: page.name,
        heading,
        badge: event.badge,
        bodyHtml, bodyText, attachments: files,
        paragraphs: [...lead, affectedLine].filter(Boolean),
        cta: { label: "View status page", url: publicUrl },
        footer: `You're subscribed to ${page.name} status updates.`,
        unsubscribeUrl,
      });
      const oneClickUnsubscribeUrl = appUrl(`/s/${page.slug}/unsubscribe/one-click?id=${r.subscriberId}&t=${r.subscriberToken}`);
      return { to: r.email, subject: `[${page.name}] ${heading}`, html, text, oneClickUnsubscribeUrl };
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
  for (const uid of plan.pushUids) {
    log.set(refs.notifications().doc(), {
      orgId, pageId, kind: event.kind, refId: event.refId, channel: "push", audience: "team", via: "personal", recipientId: uid, status: "pending_app", error: null, createdAt: now, expiresAt,
    });
  }
  await log.commit();
  return {
    subscribers: wantSubs,
    teams: audience.teams,
    notifiedTeams: plan.teamNames,
    recipientCount: plan.emails.length,
    sent,
    failed,
    pushPending: plan.pushUids.length,
  };
}

/** The part of a notify() result that's stored on the update. */
export function audienceRecord(r: Awaited<ReturnType<typeof notify>>): AudienceRecord {
  return { subscribers: r.subscribers, teams: r.teams, notifiedTeams: r.notifiedTeams, recipientCount: r.recipientCount };
}
