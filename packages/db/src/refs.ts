import type { DocumentSnapshot } from "firebase-admin/firestore";
import { firestore } from "./admin";

export const refs = {
  org: (orgId: string) => firestore().doc(`orgs/${orgId}`),
  members: (orgId: string) => firestore().collection(`orgs/${orgId}/members`),
  teams: (orgId: string) => firestore().collection(`orgs/${orgId}/teams`),
  page: (orgId: string, pageId: string) => firestore().doc(`orgs/${orgId}/pages/${pageId}`),
  summary: (orgId: string, pageId: string) => firestore().doc(`orgs/${orgId}/pages/${pageId}/summary/current`),
  groups: (orgId: string, pageId: string) => firestore().collection(`orgs/${orgId}/pages/${pageId}/groups`),
  components: (orgId: string, pageId: string) => firestore().collection(`orgs/${orgId}/pages/${pageId}/components`),
  locations: (orgId: string, pageId: string) => firestore().collection(`orgs/${orgId}/pages/${pageId}/locations`),
  uptimeDays: (orgId: string, pageId: string, componentId: string) =>
    firestore().collection(`orgs/${orgId}/pages/${pageId}/components/${componentId}/uptimeDays`),
  incidents: (orgId: string, pageId: string) => firestore().collection(`orgs/${orgId}/pages/${pageId}/incidents`),
  maintenances: (orgId: string, pageId: string) => firestore().collection(`orgs/${orgId}/pages/${pageId}/maintenances`),
  subscribers: (orgId: string, pageId: string) => firestore().collection(`orgs/${orgId}/pages/${pageId}/subscribers`),
  integrations: (orgId: string) => firestore().collection(`orgs/${orgId}/integrations`),
  auditLog: (orgId: string) => firestore().collection(`orgs/${orgId}/auditLog`),
  monitors: (orgId: string) => firestore().collection(`orgs/${orgId}/monitors`),
  metrics: (orgId: string) => firestore().collection(`orgs/${orgId}/metrics`),
  checkResults: (orgId: string, monitorId: string) => firestore().collection(`orgs/${orgId}/monitors/${monitorId}/checkResults`),
  user: (uid: string) => firestore().doc(`users/${uid}`),
  alertRules: (uid: string) => firestore().collection(`users/${uid}/alertRules`),
  devices: (uid: string) => firestore().collection(`users/${uid}/devices`),
  invites: () => firestore().collection("invites"),
  apiKeys: () => firestore().collection("apiKeys"),
  externalSources: () => firestore().collection("externalSources"),
  domain: (hostname: string) => firestore().doc(`domains/${hostname}`),
  emailDomain: (domain: string) => firestore().doc(`emailDomains/${domain}`),
  usage: (orgId: string, month: string) => firestore().doc(`orgs/${orgId}/usage/${month}`),
  smsOptOut: (phone: string) => firestore().doc(`smsOptOuts/${phone}`),
  slug: (slug: string) => firestore().doc(`slugs/${slug}`),
  ssoTenant: (tenantId: string) => firestore().doc(`ssoTenants/${tenantId}`),
  ssoDomain: (domain: string) => firestore().doc(`ssoDomains/${domain}`),
  consentLog: (orgId: string) => firestore().collection(`orgs/${orgId}/consentLog`),
  serverSecret: (name: string) => firestore().doc(`serverSecrets/${name}`),
  viewerLink: (orgId: string, pageId: string, hash: string) => firestore().doc(`orgs/${orgId}/pages/${pageId}/viewerLinks/${hash}`),
  notifications: () => firestore().collection("notifications"),
};

/** Attach the doc id to its data. */
export function withId<T>(snap: DocumentSnapshot): T {
  return { id: snap.id, ...(snap.data() as object) } as T;
}
