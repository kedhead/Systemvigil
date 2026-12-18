import { randomBytes } from "node:crypto";
import { EMAIL_CONSENT_WORDING, activeHost, customFrom, entitlementsFor, hasFeature, TRIAL_DAYS, TRIAL_PLAN, type AlertRule, type Component, type Org, type Page, type Subscriber } from "@systemvigil/core";
import { firestore } from "./admin";
import { appUrl, getMailer, renderEmail } from "./email";
import { enforceLimit } from "./plans";
import { consentRecord, logConsent } from "./compliance";
import { refs, withId } from "./refs";
import { rebuildSummary } from "./summary";
import { publicPageUrl } from "./feeds";

export class SlugTakenError extends Error {
  constructor(slug: string) {
    super(`The address "${slug}" is already taken`);
  }
}

export const RESERVED_SLUGS = new Set(["www", "app", "api", "admin", "dashboard", "status", "login", "signup", "help", "docs", "mail"]);

export interface Session {
  uid: string;
  email: string;
  orgId: string;
  pageId: string;
  role: "owner" | "admin" | "member";
}

/** Resolve the signed-in user's org + default page, or null if not onboarded. */
export async function getUserContext(uid: string): Promise<Omit<Session, "uid" | "email"> | null> {
  const user = await refs.user(uid).get();
  const orgId = user.data()?.orgId as string | undefined;
  if (!orgId) return null;
  const [org, member] = await Promise.all([refs.org(orgId).get(), refs.members(orgId).doc(uid).get()]);
  if (!org.exists || !member.exists) return null;
  return { orgId, pageId: (org.data() as Org).defaultPageId, role: member.data()!.role };
}

export async function createOrgForUser(
  uid: string,
  email: string,
  input: { orgName: string; pageName: string; slug: string; brandColor?: string },
  now = Date.now(),
) {
  if (RESERVED_SLUGS.has(input.slug)) throw new SlugTakenError(input.slug);
  const db = firestore();
  const orgRef = db.collection("orgs").doc();
  const pageRef = orgRef.collection("pages").doc();
  await db.runTransaction(async (tx) => {
    const slugRef = refs.slug(input.slug);
    const existing = await tx.get(slugRef);
    if (existing.exists) throw new SlugTakenError(input.slug);
    const userRef = refs.user(uid);
    const user = await tx.get(userRef);
    if (user.data()?.orgId) throw new Error("You already have an organization");

    tx.set(slugRef, { orgId: orgRef.id, pageId: pageRef.id });
    // New orgs start on Free with a Pro trial. Billing (Stripe) upgrades them.
    tx.set(orgRef, {
      name: input.orgName, plan: "free", trialPlan: TRIAL_PLAN, trialEndsAt: now + TRIAL_DAYS * 86_400_000,
      defaultPageId: pageRef.id, createdAt: now,
    } satisfies Omit<Org, "id">);
    tx.set(orgRef.collection("members").doc(uid), { uid, email, role: "owner", createdAt: now });
    tx.set(pageRef, {
      orgId: orgRef.id,
      name: input.pageName,
      slug: input.slug,
      branding: { brandColor: input.brandColor ?? "#4f46e5", theme: "system" },
      createdAt: now,
    } satisfies Omit<Page, "id">);
    tx.set(userRef, { email, orgId: orgRef.id, createdAt: now }, { merge: true });

    // Starter components so the page isn't empty.
    ["Website", "API"].forEach((name, i) => {
      tx.set(pageRef.collection("components").doc(), {
        name, description: "", groupId: null, status: "operational", order: i, recentUptime: {}, createdAt: now,
      } satisfies Omit<Component, "id">);
    });

    // Default alert rule: email me about major/critical incidents, quiet hours off.
    tx.set(refs.alertRules(uid).doc(), {
      uid, orgId: orgRef.id, name: "Major incidents", componentIds: [], impacts: ["major", "critical"],
      events: ["incident.created", "incident.updated", "incident.resolved"], channels: ["email"],
      quietHours: { enabled: false, startHour: 22, endHour: 7, tz: "UTC" }, criticalBypassesQuietHours: true, enabled: true, createdAt: now,
    } satisfies Omit<AlertRule, "id">);
  });
  await rebuildSummary(orgRef.id, pageRef.id, now);
  return { orgId: orgRef.id, pageId: pageRef.id };
}

export async function changeSlug(orgId: string, pageId: string, newSlug: string) {
  if (RESERVED_SLUGS.has(newSlug)) throw new SlugTakenError(newSlug);
  const db = firestore();
  await db.runTransaction(async (tx) => {
    const pageRef = refs.page(orgId, pageId);
    const page = withId<Page>(await tx.get(pageRef));
    if (page.slug === newSlug) return;
    const next = await tx.get(refs.slug(newSlug));
    if (next.exists) throw new SlugTakenError(newSlug);
    tx.delete(refs.slug(page.slug));
    tx.set(refs.slug(newSlug), { orgId, pageId });
    tx.update(pageRef, { slug: newSlug });
    // A custom domain routes by slug, so keep its claim in step.
    const host = (page as Page & { domain?: { hostname?: string } | null }).domain?.hostname;
    if (host) tx.update(refs.domain(host), { slug: newSlug });
  });
}

// ---------- Subscribers ----------

export class SubscriberLimitError extends Error {
  constructor() {
    super("This status page isn't taking new email subscribers right now. Try again later.");
  }
}

/** Visitors never see plan talk: the owner sees the limit on their Plan page. */
export async function enforceSubscriberRoom(orgId: string, now: number) {
  try {
    await enforceLimit(orgId, "subscribers", 1, now);
  } catch (e) {
    if (e instanceof Error && e.name === "PlanLimitError") throw new SubscriberLimitError();
    throw e;
  }
}

const token = () => randomBytes(24).toString("hex");

/** Double opt-in: preferences only take effect once the email link is clicked. */
export interface ConsentContext {
  ip?: string | null;
  userAgent?: string | null;
  /** Team member who imported the address. */
  by?: string | null;
  imported?: boolean;
}

export async function requestSubscription(orgId: string, pageId: string, email: string, componentIds: string[], now = Date.now(), groupIds: string[] = [], ctx: ConsentContext = {}) {
  const target = email.trim().toLowerCase();
  const pageName = ((await refs.page(orgId, pageId).get()).data() as Page | undefined)?.name ?? "this service";
  const consent = consentRecord({ method: ctx.imported ? "import_confirmed" : "web_form", wording: EMAIL_CONSENT_WORDING(pageName), ip: ctx.ip, userAgent: ctx.userAgent, by: ctx.by }, now);
  const col = refs.subscribers(orgId, pageId);
  const existing = await col.where("target", "==", target).limit(1).get();
  // People already subscribed can always change their choices.
  if (existing.empty || !existing.docs[0]!.data().confirmed) await enforceSubscriberRoom(orgId, now);
  const t = token();
  let id: string;
  if (existing.empty) {
    const ref = col.doc();
    id = ref.id;
    await ref.set({
      channel: "email", target, componentIds: [], groupIds: [], pendingComponentIds: componentIds, pendingGroupIds: groupIds, confirmed: false, token: t, createdAt: now, confirmedAt: null, consent,
    });
  } else {
    id = existing.docs[0]!.id;
    // Someone already confirmed keeps their original consent record.
    const was = existing.docs[0]!.data() as Subscriber;
    await existing.docs[0]!.ref.update({ pendingComponentIds: componentIds, pendingGroupIds: groupIds, token: t, ...(was.confirmed ? {} : { consent }) });
  }
  const page = withId<Page>(await refs.page(orgId, pageId).get());
  const org = (await refs.org(orgId).get()).data() as Org | undefined;
  const url = publicPageUrl(page.slug, `/confirm?id=${id}&t=${t}`, activeHost(page));
  const { html, text } = renderEmail({
    brandColor: page.branding.brandColor,
    pageName: page.name,
    heading: "Confirm your subscription",
    paragraphs: [
      `Confirm that you want email updates from the ${page.name} status page.`,
      componentIds.length || groupIds.length
        ? `You chose ${[componentIds.length && `${componentIds.length} component(s)`, groupIds.length && `${groupIds.length} group(s)`].filter(Boolean).join(" and ")}.`
        : "You'll get updates for all components.",
    ],
    cta: { label: "Confirm subscription", url },
    footer: `If you didn't ask for this, ignore this email.${org?.mailingAddress ? ` ${org.mailingAddress}` : ""}`,
  });
  const from = hasFeature(entitlementsFor(org), "customEmailDomain") ? customFrom(page) ?? undefined : undefined;
  await getMailer().send({ to: target, subject: `Confirm your ${page.name} status subscription`, html, text, from });
  return id;
}

export async function confirmSubscription(orgId: string, pageId: string, id: string, t: string, now = Date.now(), ip: string | null = null) {
  const ref = refs.subscribers(orgId, pageId).doc(id);
  const snap = await ref.get();
  const sub = snap.data() as (Subscriber & { pendingComponentIds?: string[] | null; pendingGroupIds?: string[] | null }) | undefined;
  if (!sub || sub.token !== t) return false;
  if (!sub.confirmed) await enforceSubscriberRoom(orgId, now);
  await ref.update({
    confirmed: true, confirmedAt: now,
    componentIds: sub.pendingComponentIds ?? sub.componentIds, groupIds: sub.pendingGroupIds ?? sub.groupIds ?? [],
    pendingComponentIds: null, pendingGroupIds: null,
    ...(sub.confirmed ? {} : { "consent.confirmedAt": now, "consent.confirmIp": ip }),
  });
  if (!sub.confirmed) await logConsent(orgId, { at: now, action: "confirmed", channel: "email", pageId, target: sub.target, method: sub.consent?.method ?? null });
  return true;
}

export async function unsubscribe(orgId: string, pageId: string, id: string, t: string) {
  const ref = refs.subscribers(orgId, pageId).doc(id);
  const snap = await ref.get();
  const sub = snap.data() as Subscriber | undefined;
  if (!sub || sub.token !== t) return false;
  await ref.delete();
  await logConsent(orgId, { at: Date.now(), action: "unsubscribed", channel: sub.channel, pageId, target: sub.target });
  return true;
}

/**
 * Admin bulk import. With `skipConfirmation` the addresses are subscribed
 * straight away (the admin vouches for consent); otherwise each one gets the
 * normal double opt-in email. Existing subscribers get their scope replaced.
 */
export async function importSubscribers(
  orgId: string,
  pageId: string,
  emails: string[],
  scope: { componentIds: string[]; groupIds: string[] },
  skipConfirmation: boolean,
  now = Date.now(),
  by: string | null = null,
) {
  const col = refs.subscribers(orgId, pageId);
  let added = 0;
  let updated = 0;
  if (!skipConfirmation) {
    // Owner-facing plan message up front; each confirmation is checked again on click.
    await enforceLimit(orgId, "subscribers", 1, now);
    for (const email of emails) await requestSubscription(orgId, pageId, email, scope.componentIds, now, scope.groupIds, { imported: true, by });
    return { added: emails.length, updated: 0, confirmationSent: true };
  }
  // Firestore "in" queries take 30 values at a time.
  const existing = new Map<string, string>();
  const alreadyConfirmed = new Set<string>();
  for (let i = 0; i < emails.length; i += 30) {
    const snap = await col.where("target", "in", emails.slice(i, i + 30)).get();
    for (const d of snap.docs) {
      const sub = d.data() as Subscriber;
      existing.set(sub.target, d.id);
      if (sub.confirmed) alreadyConfirmed.add(sub.target);
    }
  }
  await enforceLimit(orgId, "subscribers", emails.filter((e) => !alreadyConfirmed.has(e)).length, now);
  for (let i = 0; i < emails.length; i += 400) {
    const batch = firestore().batch();
    for (const email of emails.slice(i, i + 400)) {
      const id = existing.get(email);
      if (id) {
        batch.update(col.doc(id), { ...scope, confirmed: true, confirmedAt: now, pendingComponentIds: null, pendingGroupIds: null });
        updated++;
      } else {
        batch.set(col.doc(), {
          channel: "email", target: email, ...scope, confirmed: true, token: token(), createdAt: now, confirmedAt: now, importedAt: now,
          consent: { ...consentRecord({ method: "import_vouched", wording: "Imported by the team, which confirmed these people agreed to status updates.", by }, now), confirmedAt: now },
        });
        added++;
      }
    }
    await batch.commit();
  }
  for (const email of emails) await logConsent(orgId, { at: now, action: "imported", channel: "email", pageId, target: email, method: "import_vouched", by });
  return { added, updated, confirmationSent: false };
}
