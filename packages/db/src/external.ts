import {
  EXTERNAL_MAX_BYTES,
  EXTERNAL_POLL_SECONDS,
  MAX_EXTERNAL_SOURCES,
  STATUS_LABELS,
  assertFeature,
  hasFeature,
  impactForStatus,
  normalizeStatusPageUrl,
  parseStatuspageSummary,
  readVendorStatus,
  vendorAction,
  vendorComponentOptions,
  type Component,
  type ComponentStatus,
  type ExternalSource,
  type StatuspageSummary,
  type VendorComponentOption,
  type VendorReading,
} from "@systemvigil/core";
import { recordAudit } from "./audit";
import { addIncidentUpdate, createIncident, recomputeComponentStatuses, setComponentStatus } from "./incidents";
import { assertPublicHost } from "./net";
import { getEntitlements } from "./plans";
import { refs, withId } from "./refs";
import { rebuildSummary } from "./summary";

const USER_AGENT = "SystemVigil-StatusMirror/1.0 (+https://systemvigil.com)";
const TIMEOUT_MS = 8_000;
/** After this many failed reads in a row we stop retrying every 5 minutes and back off to hourly. */
const BACKOFF_AFTER = 6;

/** Fetch a vendor's Statuspage summary. Follows up to 3 redirects, re-checking each host. */
export async function fetchStatuspageSummary(input: string): Promise<{ pageUrl: string; summary: StatuspageSummary }> {
  const { pageUrl, summaryUrl } = normalizeStatusPageUrl(input);
  let url = new URL(summaryUrl);
  for (let hop = 0; hop < 4; hop++) {
    if (url.protocol !== "https:") throw new Error("Status page redirected away from https");
    await assertPublicHost(url);
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (e) {
      throw new Error(e instanceof Error && e.name === "TimeoutError" ? "Vendor status page timed out" : "Couldn't reach the vendor's status page");
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      continue;
    }
    if (res.status === 404) throw new Error("No status API at that address (looked for /api/v2/summary.json)");
    if (!res.ok) throw new Error(`Vendor status page answered HTTP ${res.status}`);
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > EXTERNAL_MAX_BYTES) throw new Error("Vendor status page response is too large");
    const text = await res.text();
    if (text.length > EXTERNAL_MAX_BYTES) throw new Error("Vendor status page response is too large");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error("That page doesn't serve a Statuspage-style status API (/api/v2/summary.json)");
    }
    // Keep the address the customer typed (pre-redirect) unless the host changed.
    const final = url.hostname === new URL(pageUrl).hostname ? pageUrl : normalizeStatusPageUrl(url.toString()).pageUrl;
    return { pageUrl: final, summary: parseStatuspageSummary(json) };
  }
  throw new Error("Vendor status page redirected too many times");
}

export interface VendorPreview {
  pageUrl: string;
  name: string;
  overall: ComponentStatus;
  components: VendorComponentOption[];
}

export async function previewVendor(input: string): Promise<VendorPreview> {
  const { pageUrl, summary } = await fetchStatuspageSummary(input);
  return { pageUrl, name: summary.page.name, overall: readVendorStatus(summary).status, components: vendorComponentOptions(summary) };
}

export async function listExternalSources(orgId: string, pageId: string): Promise<ExternalSource[]> {
  const snap = await refs.externalSources().where("orgId", "==", orgId).get();
  return snap.docs.map((d) => withId<ExternalSource>(d)).filter((x) => x.pageId === pageId).sort((a, b) => a.createdAt - b.createdAt);
}

export interface NewExternalSource {
  url: string;
  componentId: string;
  vendorComponentId: string | null;
  autoIncident: boolean;
}

/** Validates against the live vendor page, so a typo fails here and not silently in the worker. */
export async function createExternalSource(orgId: string, pageId: string, input: NewExternalSource, now = Date.now()): Promise<ExternalSource> {
  assertFeature(await getEntitlements(orgId, now), "externalMonitoring", "Third-party service monitoring");
  const existing = await refs.externalSources().where("orgId", "==", orgId).count().get();
  if (existing.data().count >= MAX_EXTERNAL_SOURCES) throw new Error(`You can watch up to ${MAX_EXTERNAL_SOURCES} third-party services`);
  const comp = await refs.components(orgId, pageId).doc(input.componentId).get();
  if (!comp.exists) throw new Error("Pick one of your components");
  const { pageUrl, summary } = await fetchStatuspageSummary(input.url);
  const vendorComponentId = input.vendorComponentId || null;
  const reading = readVendorStatus(summary, vendorComponentId);
  const dupe = await refs.externalSources().where("orgId", "==", orgId).where("componentId", "==", input.componentId).get();
  if (dupe.docs.some((d) => d.data().url === pageUrl && (d.data().vendorComponentId ?? null) === vendorComponentId)) {
    throw new Error("That component already mirrors this vendor");
  }
  const vendorComponentName = vendorComponentId ? (summary.components ?? []).find((c) => c.id === vendorComponentId)?.name ?? null : null;
  const doc: Omit<ExternalSource, "id"> = {
    orgId,
    pageId,
    componentId: input.componentId,
    provider: "statuspage",
    url: pageUrl,
    vendorName: summary.page.name,
    vendorComponentId,
    vendorComponentName,
    autoIncident: input.autoIncident,
    enabled: true,
    lastVendorStatus: null,
    lastCheckedAt: null,
    lastChangedAt: null,
    lastError: null,
    consecutiveErrors: 0,
    openIncidentId: null,
    nextRunAt: now,
    createdAt: now,
  };
  const ref = refs.externalSources().doc();
  await ref.set(doc);
  const src = { id: ref.id, ...doc };
  // Mirror right away instead of waiting for the next worker pass.
  await applyReading(src, reading, now);
  return src;
}

export async function getExternalSource(orgId: string, id: string): Promise<ExternalSource | null> {
  const snap = await refs.externalSources().doc(id).get();
  if (!snap.exists || snap.data()!.orgId !== orgId) return null;
  return withId<ExternalSource>(snap);
}

export async function setExternalSourceEnabled(orgId: string, id: string, enabled: boolean): Promise<ExternalSource | null> {
  const src = await getExternalSource(orgId, id);
  if (!src) return null;
  await refs.externalSources().doc(id).update({ enabled, nextRunAt: Date.now(), consecutiveErrors: 0 });
  return src;
}

/** Stop mirroring. The component goes back to whatever your own incidents say. */
export async function deleteExternalSource(orgId: string, id: string): Promise<ExternalSource | null> {
  const src = await getExternalSource(orgId, id);
  if (!src) return null;
  await refs.externalSources().doc(id).delete();
  if (src.lastVendorStatus && src.lastVendorStatus !== "operational" && !src.openIncidentId) {
    await recomputeComponentStatuses(src.orgId, src.pageId, [src.componentId]);
    await rebuildSummary(src.orgId, src.pageId);
  }
  return src;
}

export async function deleteExternalSourcesForComponent(orgId: string, componentId: string): Promise<number> {
  const snap = await refs.externalSources().where("orgId", "==", orgId).where("componentId", "==", componentId).get();
  await Promise.all(snap.docs.map((d) => d.ref.delete()));
  return snap.size;
}

function sourceLabel(src: Pick<ExternalSource, "vendorName" | "vendorComponentName">): string {
  return src.vendorComponentName ? `${src.vendorName} ${src.vendorComponentName}` : src.vendorName;
}

/** Act on one reading: mirror the status, and open/update/resolve an incident if asked to. */
export async function applyReading(src: ExternalSource, reading: VendorReading, now = Date.now()): Promise<void> {
  const ref = refs.externalSources().doc(src.id);
  let openIncidentId = src.openIncidentId;
  // Someone resolved or deleted our incident by hand: forget it.
  if (openIncidentId) {
    const inc = await refs.incidents(src.orgId, src.pageId).doc(openIncidentId).get();
    if (!inc.exists || inc.data()!.status === "resolved") openIncidentId = null;
  }
  const action = vendorAction(src.lastVendorStatus, reading.status, { autoIncident: src.autoIncident, openIncident: !!openIncidentId });
  const patch: Partial<ExternalSource> = {
    lastVendorStatus: reading.status,
    lastCheckedAt: now,
    lastError: null,
    consecutiveErrors: 0,
    openIncidentId,
    nextRunAt: now + EXTERNAL_POLL_SECONDS * 1000,
  };
  if (action.kind === "none") {
    await ref.update(patch);
    return;
  }
  patch.lastChangedAt = now;
  const comp = await refs.components(src.orgId, src.pageId).doc(src.componentId).get();
  const compName = (comp.data() as Component | undefined)?.name ?? "A component";
  const vendor = sourceLabel(src);
  const by = `${src.vendorName} status page`;
  const sys = { actorUid: null, actorEmail: null, via: "system" as const, at: now };
  const theirs = reading.incident ? ` ${src.vendorName} says: "${reading.incident.name}"${reading.incident.link ? ` (${reading.incident.link})` : ""}.` : "";
  const label = STATUS_LABELS[reading.status].toLowerCase();

  switch (action.kind) {
    case "open_incident": {
      const title = `${compName} affected by a problem at ${src.vendorName}`;
      openIncidentId = await createIncident(src.orgId, src.pageId, {
        title,
        message: `${vendor} is reporting ${label}, which affects ${compName}.${theirs} We're monitoring their progress.`,
        status: "identified",
        impact: impactForStatus(action.status),
        componentIds: [src.componentId],
        componentStatus: action.status,
        notify: true,
      }, now);
      patch.openIncidentId = openIncidentId;
      await recordAudit(src.orgId, { ...sys, action: "incident.created", target: { type: "incident", id: openIncidentId, name: title }, details: { by, vendorStatus: reading.status } });
      break;
    }
    case "update_incident": {
      await addIncidentUpdate(src.orgId, src.pageId, openIncidentId!, {
        status: "identified",
        message: `${vendor} now reports ${label}.${theirs}`,
        impact: impactForStatus(action.status),
        componentStatus: action.status,
        // Tell people when it gets worse; an improvement waits for the resolve.
        notify: action.worse,
      }, now);
      await recordAudit(src.orgId, { ...sys, action: "incident.update_posted", target: { type: "incident", id: openIncidentId! }, details: { by, vendorStatus: reading.status } });
      break;
    }
    case "resolve_incident": {
      await addIncidentUpdate(src.orgId, src.pageId, openIncidentId!, {
        status: "resolved",
        message: `${vendor} is ${action.then === "maintenance" ? "now in scheduled maintenance" : "operational again"}. This incident has been resolved.`,
        notify: true,
      }, now);
      patch.openIncidentId = null;
      await recordAudit(src.orgId, { ...sys, action: "incident.resolved", target: { type: "incident", id: openIncidentId! }, details: { by } });
      if (action.then === "maintenance") {
        await setComponentStatus(src.orgId, src.pageId, [src.componentId], "maintenance");
        await rebuildSummary(src.orgId, src.pageId, now);
      }
      break;
    }
    case "set_status":
    case "clear_status": {
      if (action.kind === "set_status") await setComponentStatus(src.orgId, src.pageId, [src.componentId], action.status);
      else await recomputeComponentStatuses(src.orgId, src.pageId, [src.componentId]);
      await rebuildSummary(src.orgId, src.pageId, now);
      await recordAudit(src.orgId, { ...sys, action: "component.status_changed", target: { type: "component", id: src.componentId, name: compName }, details: { to: action.kind === "set_status" ? action.status : "operational", by } });
      break;
    }
  }
  await ref.update(patch);
}

/** Record a failed read. Status stays as it was: no data isn't an outage. */
async function recordFailure(src: ExternalSource, error: string, now: number) {
  const errors = (src.consecutiveErrors ?? 0) + 1;
  await refs.externalSources().doc(src.id).update({
    lastCheckedAt: now,
    lastError: error,
    consecutiveErrors: errors,
    nextRunAt: now + (errors >= BACKOFF_AFTER ? 3600 : EXTERNAL_POLL_SECONDS) * 1000,
  });
}

/** Worker: read every vendor page that's due. One fetch per vendor page per pass. */
export async function runExternalSources(now = Date.now()) {
  const due = await refs.externalSources().where("nextRunAt", "<=", now).limit(500).get();
  const sources = due.docs.map((d) => withId<ExternalSource>(d)).filter((s) => s.enabled);
  const plans = new Map<string, boolean>();
  const pages = new Map<string, Promise<StatuspageSummary>>();
  let checked = 0;
  let changed = 0;
  for (const src of sources) {
    if (!plans.has(src.orgId)) plans.set(src.orgId, hasFeature(await getEntitlements(src.orgId, now), "externalMonitoring"));
    if (!plans.get(src.orgId)) {
      // Downgraded: keep the setup, check back hourly in case they upgrade.
      await refs.externalSources().doc(src.id).update({ nextRunAt: now + 3600_000, lastError: "Paused: your plan doesn't include third-party monitoring" });
      continue;
    }
    if (!pages.has(src.url)) pages.set(src.url, fetchStatuspageSummary(src.url).then((r) => r.summary));
    checked++;
    try {
      const summary = await pages.get(src.url)!;
      const reading = readVendorStatus(summary, src.vendorComponentId);
      if (reading.status !== (src.lastVendorStatus ?? "operational")) changed++;
      await applyReading(src, reading, now);
    } catch (e) {
      await recordFailure(src, e instanceof Error ? e.message : String(e), now).catch(() => {});
    }
  }
  return { due: due.size, checked, changed, vendors: pages.size };
}
