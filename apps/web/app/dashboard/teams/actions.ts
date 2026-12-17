"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { parseEmailList, teamInputSchema } from "@systemvigil/core";
import { createTeam, deleteTeam, refs, setTeamMuted, updateTeam, withId } from "@systemvigil/db";
import type { Component } from "@systemvigil/core";
import { requireEditor, requireSession } from "@/lib/session";
import { attempt, audit, bool, list, num, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

function parse(fd: FormData) {
  const { emails, invalid } = parseEmailList(str(fd, "emails"));
  if (invalid.length) throw new Error(`These don't look like email addresses: ${invalid.slice(0, 5).join(", ")}`);
  return teamInputSchema.parse({
    name: str(fd, "name"),
    description: str(fd, "description") || undefined,
    memberUids: list(fd, "memberUids"),
    emails,
    componentIds: list(fd, "componentIds"),
    groupIds: list(fd, "groupIds"),
    impacts: list(fd, "impacts"),
    events: list(fd, "events"),
    quietHours: { enabled: bool(fd, "quietEnabled"), startHour: num(fd, "quietStart"), endHour: num(fd, "quietEnd"), tz: str(fd, "tz") || "UTC" },
    criticalBypassesQuietHours: bool(fd, "criticalBypass"),
    push: bool(fd, "push"),
  });
}

export async function saveTeam(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await requireEditor();
    const input = parse(fd);
    const id = str(fd, "id");
    if (id) await updateTeam(s.orgId, id, input);
    const newId = id ? id : await createTeam(s.orgId, input);
    await audit(s, id ? "team.edited" : "team.created", { type: "team", id: newId, name: input.name }, { people: input.memberUids.length, emails: input.emails.length });
    revalidatePath("/dashboard", "layout");
    return id ? "Team saved" : `Added ${input.name}`;
  });
}

export async function toggleTeam(fd: FormData) {
  const s = await requireEditor();
  await updateTeam(s.orgId, str(fd, "id"), { enabled: str(fd, "enabled") === "true" });
  await audit(s, str(fd, "enabled") === "true" ? "team.turned_on" : "team.turned_off", { type: "team", id: str(fd, "id") });
  revalidatePath("/dashboard", "layout");
}

export async function removeTeam(fd: FormData) {
  const s = await requireEditor();
  const name = (await refs.teams(s.orgId).doc(str(fd, "id")).get()).data()?.name;
  await deleteTeam(s.orgId, str(fd, "id"));
  await audit(s, "team.deleted", { type: "team", id: str(fd, "id"), name });
  revalidatePath("/dashboard", "layout");
}

/** Any member can mute a team for themselves. */
export async function muteTeam(fd: FormData) {
  const s = await requireSession();
  await setTeamMuted(s.orgId, s.uid, str(fd, "id"), str(fd, "muted") === "true");
  revalidatePath("/dashboard/teams");
}

/** One-click "email list for this component" from the Components page. */
export async function createListForComponent(fd: FormData) {
  const s = await requireEditor();
  const snap = await refs.components(s.orgId, s.pageId).doc(str(fd, "componentId")).get();
  if (!snap.exists) throw new Error("Component not found");
  const c = withId<Component>(snap);
  const id = await createTeam(s.orgId, {
    name: `${c.name} list`,
    description: `Everyone who should hear about ${c.name}.`,
    memberUids: [],
    emails: [],
    componentIds: [c.id],
    groupIds: [],
    impacts: ["none", "minor", "major", "critical"],
    events: ["incident.created", "incident.updated", "incident.resolved", "maintenance.scheduled", "maintenance.started", "maintenance.completed"],
    quietHours: { enabled: false, startHour: 22, endHour: 7, tz: "UTC" },
    criticalBypassesQuietHours: true,
    push: true,
  });
  await audit(s, "team.created", { type: "team", id, name: `${c.name} list` });
  revalidatePath("/dashboard", "layout");
  redirect(`/dashboard/teams?open=${id}#team-${id}`);
}
