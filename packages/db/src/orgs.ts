import { randomBytes } from "node:crypto";
import type { AlertRule, Component, Org, Page, Subscriber } from "@systemvigil/core";
import { firestore } from "./admin";
import { appUrl, getMailer, renderEmail } from "./email";
import { refs, withId } from "./refs";
import { rebuildSummary } from "./summary";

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
    tx.set(orgRef, { name: input.orgName, plan: "poc", defaultPageId: pageRef.id, createdAt: now } satisfies Omit<Org, "id">);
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
  });
}

// ---------- Subscribers ----------

const token = () => randomBytes(24).toString("hex");

/** Double opt-in: preferences only take effect once the email link is clicked. */
export async function requestSubscription(orgId: string, pageId: string, email: string, componentIds: string[], now = Date.now()) {
  const target = email.trim().toLowerCase();
  const col = refs.subscribers(orgId, pageId);
  const existing = await col.where("target", "==", target).limit(1).get();
  const t = token();
  let id: string;
  if (existing.empty) {
    const ref = col.doc();
    id = ref.id;
    await ref.set({
      channel: "email", target, componentIds: [], pendingComponentIds: componentIds, confirmed: false, token: t, createdAt: now, confirmedAt: null,
    });
  } else {
    id = existing.docs[0]!.id;
    await existing.docs[0]!.ref.update({ pendingComponentIds: componentIds, token: t });
  }
  const page = withId<Page>(await refs.page(orgId, pageId).get());
  const url = appUrl(`/s/${page.slug}/confirm?id=${id}&t=${t}`);
  const { html, text } = renderEmail({
    brandColor: page.branding.brandColor,
    pageName: page.name,
    heading: "Confirm your subscription",
    paragraphs: [
      `Confirm that you want email updates from the ${page.name} status page.`,
      componentIds.length ? `You chose ${componentIds.length} component(s).` : "You'll get updates for all components.",
    ],
    cta: { label: "Confirm subscription", url },
    footer: "If you didn't ask for this, ignore this email.",
  });
  await getMailer().send({ to: target, subject: `Confirm your ${page.name} status subscription`, html, text });
  return id;
}

export async function confirmSubscription(orgId: string, pageId: string, id: string, t: string, now = Date.now()) {
  const ref = refs.subscribers(orgId, pageId).doc(id);
  const snap = await ref.get();
  const sub = snap.data() as (Subscriber & { pendingComponentIds?: string[] }) | undefined;
  if (!sub || sub.token !== t) return false;
  await ref.update({ confirmed: true, confirmedAt: now, componentIds: sub.pendingComponentIds ?? sub.componentIds, pendingComponentIds: null });
  return true;
}

export async function unsubscribe(orgId: string, pageId: string, id: string, t: string) {
  const ref = refs.subscribers(orgId, pageId).doc(id);
  const snap = await ref.get();
  if (!snap.exists || (snap.data() as Subscriber).token !== t) return false;
  await ref.delete();
  return true;
}
