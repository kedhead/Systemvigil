import "server-only";
import { listTeams, refs, withId, listLocations } from "@systemvigil/db";
import { teamComponentIds, type AlertRule, type Component, type ComponentGroup, type Incident, type Maintenance, type Member, type Monitor, type Page, type Subscriber, type Team } from "@systemvigil/core";
import type { Session } from "@systemvigil/db";

export async function loadPage(s: Session) {
  return withId<Page>(await refs.page(s.orgId, s.pageId).get());
}
export async function loadLocations(s: Session) {
  return listLocations(s.orgId, s.pageId);
}
export async function loadComponents(s: Session) {
  const [g, c] = await Promise.all([
    refs.groups(s.orgId, s.pageId).orderBy("order").get(),
    refs.components(s.orgId, s.pageId).orderBy("order").get(),
  ]);
  return { groups: g.docs.map((d) => withId<ComponentGroup>(d)), components: c.docs.map((d) => withId<Component>(d)) };
}
export async function loadIncidents(s: Session, limit = 50) {
  const snap = await refs.incidents(s.orgId, s.pageId).orderBy("createdAt", "desc").limit(limit).get();
  return snap.docs.map((d) => withId<Incident>(d));
}
export async function loadMaintenances(s: Session, limit = 50) {
  const snap = await refs.maintenances(s.orgId, s.pageId).orderBy("scheduledStart", "desc").limit(limit).get();
  return snap.docs.map((d) => withId<Maintenance>(d));
}
export async function loadMonitors(s: Session) {
  const snap = await refs.monitors(s.orgId).where("pageId", "==", s.pageId).get();
  return snap.docs.map((d) => withId<Monitor>(d)).sort((a, b) => a.createdAt - b.createdAt);
}
export async function loadSubscribers(s: Session) {
  const snap = await refs.subscribers(s.orgId, s.pageId).orderBy("createdAt", "desc").limit(500).get();
  return snap.docs.map((d) => withId<Subscriber>(d));
}
export async function loadAlertRules(s: Session) {
  const snap = await refs.alertRules(s.uid).where("orgId", "==", s.orgId).get();
  return snap.docs.map((d) => withId<AlertRule>(d)).sort((a, b) => a.createdAt - b.createdAt);
}
export async function loadTeams(s: Session) {
  return listTeams(s.orgId);
}
export async function loadMembers(s: Session) {
  const snap = await refs.members(s.orgId).get();
  return snap.docs.map((d) => ({ ...(d.data() as Member), uid: d.id }));
}

/** Teams in the shape the AudiencePicker wants. */
export function audienceTeams(teams: Team[], components: Component[]) {
  const groupOf = new Map(components.map((c) => [c.id, c.groupId ?? null]));
  return teams.map((t) => {
    const scope = teamComponentIds(t, groupOf);
    return { id: t.id, name: t.name, scope: scope ? [...scope] : null, enabled: t.enabled, recipients: t.memberUids.length + t.emails.length };
  });
}
