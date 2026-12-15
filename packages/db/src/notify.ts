import { Timestamp } from "firebase-admin/firestore";
import {
  componentsMatch,
  ruleMatches,
  type AlertRule,
  type Component,
  type EventKind,
  type IncidentImpact,
  type Member,
  type Page,
  type Subscriber,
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

/**
 * Fan a page event out to confirmed email subscribers and to team members
 * whose alert rules match. Push (FCM) is logged as pending until the mobile
 * app lands. POC runs inline; MVP moves the fan-out to Cloud Tasks.
 */
export async function notify(orgId: string, pageId: string, event: NotifyEvent, now = Date.now()) {
  const [pageSnap, compsSnap, subsSnap, rulesSnap, membersSnap] = await Promise.all([
    refs.page(orgId, pageId).get(),
    refs.components(orgId, pageId).get(),
    refs.subscribers(orgId, pageId).where("confirmed", "==", true).get(),
    firestore().collectionGroup("alertRules").where("orgId", "==", orgId).get(),
    refs.members(orgId).get(),
  ]);
  const page = withId<Page>(pageSnap);
  const compNames = new Map(compsSnap.docs.map((d) => [d.id, (d.data() as Component).name]));
  const affected = event.componentIds.map((id) => compNames.get(id)).filter(Boolean) as string[];
  const publicUrl = appUrl(`/s/${page.slug}${event.path}`);
  const heading = `${HEADINGS[event.kind]}: ${event.title}`;
  const affectedLine = affected.length ? `Affected: ${affected.join(", ")}` : "";

  const messages: Array<{ msg: EmailMessage; audience: "subscriber" | "team"; recipientId: string }> = [];

  // Subscribers
  for (const doc of subsSnap.docs) {
    const sub = withId<Subscriber>(doc);
    if (!componentsMatch(sub.componentIds, event.componentIds)) continue;
    const unsubscribeUrl = appUrl(`/s/${page.slug}/unsubscribe?id=${sub.id}&t=${sub.token}`);
    const { html, text } = renderEmail({
      brandColor: page.branding.brandColor,
      pageName: page.name,
      heading,
      badge: event.badge,
      paragraphs: [event.message, affectedLine].filter(Boolean),
      cta: { label: "View status page", url: publicUrl },
      footer: `You're subscribed to ${page.name} status updates.`,
      unsubscribeUrl,
    });
    const oneClickUnsubscribeUrl = appUrl(`/s/${page.slug}/unsubscribe/one-click?id=${sub.id}&t=${sub.token}`);
    messages.push({ msg: { to: sub.target, subject: `[${page.name}] ${heading}`, html, text, oneClickUnsubscribeUrl }, audience: "subscriber", recipientId: sub.id });
  }

  // Team alert rules (one email per member even if several rules match)
  const members = new Map(membersSnap.docs.map((d) => [d.id, d.data() as Member]));
  const alertEvent = { kind: event.kind, impact: event.impact, componentIds: event.componentIds };
  const pushPending = new Set<string>();
  const emailed = new Set<string>();
  for (const doc of rulesSnap.docs) {
    const rule = withId<AlertRule>(doc);
    const member = members.get(rule.uid);
    if (!member) continue;
    if (!emailed.has(rule.uid) && ruleMatches(rule, alertEvent, "email", now)) {
      emailed.add(rule.uid);
      const { html, text } = renderEmail({
        brandColor: page.branding.brandColor,
        pageName: `${page.name} · team alert`,
        heading,
        badge: `${event.badge} · impact ${event.impact}`,
        paragraphs: [event.message, affectedLine, `Matched your alert rule "${rule.name}".`].filter(Boolean),
        cta: { label: "Open dashboard", url: appUrl("/dashboard") },
        footer: "Manage your alert rules in System Vigil under Alerts.",
      });
      messages.push({ msg: { to: member.email, subject: `[Alert] ${heading}`, html, text }, audience: "team", recipientId: rule.uid });
    }
    if (ruleMatches(rule, alertEvent, "push", now)) pushPending.add(rule.uid);
  }

  const mailer = getMailer();
  const log = firestore().batch();
  const expiresAt = Timestamp.fromMillis(now + 90 * 86_400_000);
  let sent = 0;
  let failed = 0;
  await pool(messages, 8, async ({ msg, audience, recipientId }) => {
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
      orgId, pageId, kind: event.kind, refId: event.refId, channel: "email", audience, recipientId, to: msg.to, status, error, createdAt: now, expiresAt,
    });
  });
  for (const uid of pushPending) {
    log.set(refs.notifications().doc(), {
      orgId, pageId, kind: event.kind, refId: event.refId, channel: "push", audience: "team", recipientId: uid, status: "pending_app", error: null, createdAt: now, expiresAt,
    });
  }
  await log.commit();
  return { sent, failed, pushPending: pushPending.size };
}
