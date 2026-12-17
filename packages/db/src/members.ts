import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  INVITE_TTL_DAYS,
  assertWithinLimit,
  canChangeRole,
  canRemove,
  inviteIsOpen,
  type AlertRule,
  type Invite,
  type Member,
  type Org,
  type Page,
  type Role,
} from "@systemvigil/core";
import { FieldValue } from "firebase-admin/firestore";
import { firestore } from "./admin";
import { appUrl, getMailer, renderEmail } from "./email";
import { recordAudit } from "./audit";
import { getEntitlements } from "./plans";
import { refs, withId } from "./refs";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

function tokenMatches(invite: Invite, token: string): boolean {
  const a = Buffer.from(invite.tokenHash, "hex");
  const b = Buffer.from(hash(token), "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function listMembers(orgId: string): Promise<Member[]> {
  const snap = await refs.members(orgId).orderBy("createdAt").get();
  return snap.docs.map((d) => ({ ...(d.data() as Member), uid: d.id }));
}

export async function listOpenInvites(orgId: string, now = Date.now()): Promise<Invite[]> {
  const snap = await refs.invites().where("orgId", "==", orgId).get();
  return snap.docs
    .map((d) => withId<Invite>(d))
    .filter((i) => inviteIsOpen(i, now))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** Seats in use: members plus invites that could still be accepted. */
export async function seatsUsed(orgId: string, now = Date.now(), exceptEmail?: string) {
  const [members, invites] = await Promise.all([refs.members(orgId).count().get(), listOpenInvites(orgId, now)]);
  return members.data().count + invites.filter((i) => i.email !== exceptEmail).length;
}

export async function createInvite(
  orgId: string,
  by: { uid: string; email: string; role: Role },
  input: { email: string; role: Role },
  now = Date.now(),
): Promise<{ id: string; resent: boolean }> {
  if (by.role === "member") throw new Error("Only owners and admins can invite people.");
  const already = await refs.members(orgId).where("email", "==", input.email).limit(1).get();
  if (!already.empty) throw new Error(`${input.email} is already a member.`);

  assertWithinLimit(await getEntitlements(orgId, now), "members", await seatsUsed(orgId, now, input.email));

  const token = randomBytes(24).toString("hex");
  const existing = (await listOpenInvites(orgId, now)).find((i) => i.email === input.email);
  const ref = existing ? refs.invites().doc(existing.id) : refs.invites().doc();
  const doc: Omit<Invite, "id"> = {
    orgId, email: input.email, role: input.role, tokenHash: hash(token),
    invitedByUid: by.uid, invitedByEmail: by.email,
    createdAt: now, expiresAt: now + INVITE_TTL_DAYS * 86_400_000, acceptedAt: null, acceptedByUid: null,
  };
  await ref.set(doc);

  const org = (await refs.org(orgId).get()).data() as Org;
  const page = withId<Page>(await refs.page(orgId, org.defaultPageId).get());
  const url = appUrl(`/invite/${ref.id}?t=${token}`);
  const { html, text } = renderEmail({
    brandColor: page.branding.brandColor,
    pageName: org.name,
    heading: `Join ${org.name} on System Vigil`,
    paragraphs: [
      `${by.email} invited you to help run the ${page.name} status page as ${input.role === "admin" ? "an admin" : "a member"}.`,
      `Sign in or create an account with ${input.email} to accept. The link works for ${INVITE_TTL_DAYS} days.`,
    ],
    cta: { label: "Accept invitation", url },
    footer: "If you weren't expecting this, you can ignore this email.",
  });
  await getMailer().send({ to: input.email, subject: `${by.email} invited you to ${org.name} on System Vigil`, html, text });
  return { id: ref.id, resent: !!existing };
}

export async function revokeInvite(orgId: string, id: string) {
  const ref = refs.invites().doc(id);
  const snap = await ref.get();
  if (!snap.exists || (snap.data() as Invite).orgId !== orgId) throw new Error("Invitation not found");
  await ref.delete();
  return snap.data() as Invite;
}

export type InviteView =
  | { state: "invalid" }
  | { state: "expired" | "accepted"; orgName: string }
  | { state: "open"; invite: Invite; orgName: string; pageName: string };

/** What the invite link should show. The token must match. */
export async function viewInvite(id: string, token: string, now = Date.now()): Promise<InviteView> {
  const snap = await refs.invites().doc(id).get();
  if (!snap.exists || !token) return { state: "invalid" };
  const invite = withId<Invite>(snap);
  if (!tokenMatches(invite, token)) return { state: "invalid" };
  const org = (await refs.org(invite.orgId).get()).data() as Org | undefined;
  if (!org) return { state: "invalid" };
  if (invite.acceptedAt) return { state: "accepted", orgName: org.name };
  if (invite.expiresAt <= now) return { state: "expired", orgName: org.name };
  const page = (await refs.page(invite.orgId, org.defaultPageId).get()).data() as Page | undefined;
  return { state: "open", invite, orgName: org.name, pageName: page?.name ?? org.name };
}

export class InviteError extends Error {}

export async function acceptInvite(id: string, token: string, user: { uid: string; email: string }, now = Date.now()) {
  const db = firestore();
  const inviteRef = refs.invites().doc(id);
  const pre = await inviteRef.get();
  if (!pre.exists) throw new InviteError("This invitation link is invalid.");
  const orgId = (pre.data() as Invite).orgId;
  const plan = await getEntitlements(orgId, now);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(inviteRef);
    const invite = withId<Invite>(snap);
    if (!tokenMatches(invite, token)) throw new InviteError("This invitation link is invalid.");
    if (invite.acceptedAt) throw new InviteError("This invitation was already used.");
    if (invite.expiresAt <= now) throw new InviteError("This invitation has expired. Ask for a new one.");
    if (invite.email !== user.email.trim().toLowerCase()) {
      throw new InviteError(`This invitation is for ${invite.email}. Sign in with that address to accept it.`);
    }
    const userRef = refs.user(user.uid);
    const u = await tx.get(userRef);
    const current = u.data()?.orgId as string | undefined;
    if (current && current !== orgId) throw new InviteError("Your account already belongs to another organization. One organization per account for now.");
    const memberRef = refs.members(orgId).doc(user.uid);
    const existing = await tx.get(memberRef);
    if (!existing.exists) {
      const count = (await tx.get(refs.members(orgId).count())).data().count;
      assertWithinLimit(plan, "members", count);
      tx.set(memberRef, { uid: user.uid, email: invite.email, role: invite.role, createdAt: now } satisfies Member);
      // Same starting alert as owners get: email me about major and critical incidents.
      tx.set(refs.alertRules(user.uid).doc(), {
        uid: user.uid, orgId, name: "Major incidents", componentIds: [], impacts: ["major", "critical"],
        events: ["incident.created", "incident.updated", "incident.resolved"], channels: ["email"],
        quietHours: { enabled: false, startHour: 22, endHour: 7, tz: "UTC" }, criticalBypassesQuietHours: true, enabled: true, createdAt: now,
      } satisfies Omit<AlertRule, "id">);
    }
    tx.set(userRef, { email: user.email, orgId, ...(u.exists ? {} : { createdAt: now }) }, { merge: true });
    tx.update(inviteRef, { acceptedAt: now, acceptedByUid: user.uid });
  });
  await recordAudit(orgId, {
    actorUid: user.uid, actorEmail: user.email, via: "dashboard", action: "member.joined",
    target: { type: "member", id: user.uid, name: user.email }, details: { role: (pre.data() as Invite).role },
  });
  return { orgId };
}

async function ownerCount(orgId: string) {
  return (await refs.members(orgId).where("role", "==", "owner").count().get()).data().count;
}

export async function changeMemberRole(orgId: string, actor: { uid: string; role: Role }, uid: string, next: Role) {
  const ref = refs.members(orgId).doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("That person isn't a member any more.");
  const target = (snap.data() as Member).role;
  if (target === next) return null;
  const why = canChangeRole(actor.role, target, next, await ownerCount(orgId));
  if (why) throw new Error(why);
  await ref.update({ role: next });
  return { email: (snap.data() as Member).email, from: target };
}

/** Remove someone (or leave). Their account stays; it just loses access to this org. */
export async function removeMember(orgId: string, actor: { uid: string; role: Role }, uid: string) {
  const ref = refs.members(orgId).doc(uid);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const target = snap.data() as Member;
  const why = canRemove(actor.role, target.role, actor.uid === uid, await ownerCount(orgId));
  if (why) throw new Error(why);

  const [teams, rules, user] = await Promise.all([
    refs.teams(orgId).where("memberUids", "array-contains", uid).get(),
    refs.alertRules(uid).where("orgId", "==", orgId).get(),
    refs.user(uid).get(),
  ]);
  const batch = firestore().batch();
  batch.delete(ref);
  for (const t of teams.docs) batch.update(t.ref, { memberUids: FieldValue.arrayRemove(uid) });
  for (const r of rules.docs) batch.delete(r.ref);
  if (user.data()?.orgId === orgId) batch.update(user.ref, { orgId: FieldValue.delete() });
  await batch.commit();
  return target;
}
