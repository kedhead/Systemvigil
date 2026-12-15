import { FieldValue } from "firebase-admin/firestore";
import type { Team } from "@systemvigil/core";
import { refs, withId } from "./refs";

export type TeamInput = Omit<Team, "id" | "enabled" | "createdAt" | "updatedAt">;

export async function listTeams(orgId: string): Promise<Team[]> {
  const snap = await refs.teams(orgId).get();
  return snap.docs.map((d) => withId<Team>(d)).sort((a, b) => a.name.localeCompare(b.name));
}

export async function createTeam(orgId: string, input: TeamInput, now = Date.now()) {
  const ref = refs.teams(orgId).doc();
  await ref.set({ ...input, enabled: true, createdAt: now, updatedAt: now } satisfies Omit<Team, "id">);
  return ref.id;
}

export async function updateTeam(orgId: string, teamId: string, input: Partial<TeamInput> & { enabled?: boolean }, now = Date.now()) {
  const ref = refs.teams(orgId).doc(teamId);
  if (!(await ref.get()).exists) throw new Error("Team not found");
  await ref.update({ ...input, updatedAt: now });
}

export async function deleteTeam(orgId: string, teamId: string) {
  await refs.teams(orgId).doc(teamId).delete();
  const muted = await refs.members(orgId).where("mutedTeamIds", "array-contains", teamId).get();
  await Promise.all(muted.docs.map((d) => d.ref.update({ mutedTeamIds: FieldValue.arrayRemove(teamId) })));
}

/** A member mutes a team for themselves without leaving it. */
export async function setTeamMuted(orgId: string, uid: string, teamId: string, muted: boolean) {
  await refs.members(orgId).doc(uid).update({ mutedTeamIds: muted ? FieldValue.arrayUnion(teamId) : FieldValue.arrayRemove(teamId) });
}
