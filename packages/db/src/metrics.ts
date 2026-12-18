import { addPoints, emptySeries, type Metric, type MetricInput, type PublicMetric } from "@systemvigil/core";
import { firestore } from "./admin";
import { enforceLimit, getEntitlements, shownMetrics } from "./plans";
import { refs, withId } from "./refs";

export async function listMetrics(orgId: string, pageId: string): Promise<Metric[]> {
  const snap = await refs.metrics(orgId).where("pageId", "==", pageId).get();
  return snap.docs.map((d) => withId<Metric>(d)).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

/** Visible metrics for the status page, with only what the page needs. */
export async function publicMetrics(orgId: string, pageId: string): Promise<PublicMetric[]> {
  const [metrics, shown] = await Promise.all([listMetrics(orgId, pageId), metricsWithinPlan(orgId)]);
  return metrics
    .filter((m) => m.visible && shown.has(m.id))
    .map((m) => ({ id: m.id, name: m.name, suffix: m.suffix, decimals: m.decimals, series: m.series ?? emptySeries() }));
}

async function linkMonitor(orgId: string, monitorId: string, metricId: string | null) {
  await refs.monitors(orgId).doc(monitorId).update({ metricId }).catch(() => undefined);
}

async function assertMonitor(orgId: string, pageId: string, monitorId: string) {
  const snap = await refs.monitors(orgId).doc(monitorId).get();
  if (!snap.exists || snap.data()?.pageId !== pageId) throw new Error("That uptime check no longer exists");
}

export async function createMetric(orgId: string, pageId: string, input: MetricInput, now = Date.now()): Promise<string> {
  await enforceLimit(orgId, "metrics");
  if (input.source.type === "monitor") await assertMonitor(orgId, pageId, input.source.monitorId);
  const existing = await listMetrics(orgId, pageId);
  const doc: Omit<Metric, "id"> = {
    ...input, pageId, order: existing.length ? Math.max(...existing.map((m) => m.order)) + 1 : 0,
    series: emptySeries(), lastValue: null, lastAt: null, createdAt: now, updatedAt: now,
  };
  const ref = await refs.metrics(orgId).add(doc);
  if (input.source.type === "monitor") await linkMonitor(orgId, input.source.monitorId, ref.id);
  return ref.id;
}

/** Edits keep the collected data unless the source changes. */
export async function updateMetric(orgId: string, pageId: string, id: string, input: MetricInput, now = Date.now()) {
  const ref = refs.metrics(orgId).doc(id);
  const before = withId<Metric>(await ref.get());
  const sameSource =
    before.source.type === input.source.type &&
    (input.source.type !== "monitor" || (before.source.type === "monitor" && before.source.monitorId === input.source.monitorId));
  if (!sameSource && input.source.type === "monitor") await assertMonitor(orgId, pageId, input.source.monitorId);
  await ref.update({ ...input, updatedAt: now, ...(sameSource ? {} : { series: emptySeries(), lastValue: null, lastAt: null }) });
  if (!sameSource) {
    if (before.source.type === "monitor") await linkMonitor(orgId, before.source.monitorId, null);
    if (input.source.type === "monitor") await linkMonitor(orgId, input.source.monitorId, id);
  }
  return { before, sourceChanged: !sameSource };
}

export async function setMetricVisible(orgId: string, id: string, visible: boolean) {
  await refs.metrics(orgId).doc(id).update({ visible, updatedAt: Date.now() });
}

/** Swap a metric with its neighbour. */
export async function moveMetric(orgId: string, pageId: string, id: string, dir: "up" | "down") {
  const list = await listMetrics(orgId, pageId);
  const i = list.findIndex((m) => m.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= list.length) return;
  const batch = firestore().batch();
  list.forEach((m, k) => {
    const order = k === i ? j : k === j ? i : k;
    if (m.order !== order) batch.update(refs.metrics(orgId).doc(m.id), { order });
  });
  await batch.commit();
}

export async function deleteMetric(orgId: string, id: string): Promise<Metric | null> {
  const ref = refs.metrics(orgId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const m = withId<Metric>(snap);
  await ref.delete();
  if (m.source.type === "monitor") await linkMonitor(orgId, m.source.monitorId, null);
  return m;
}

/** Fold data points into a metric's series. Times are milliseconds. */
export async function recordMetricPoints(orgId: string, id: string, points: Array<{ t: number; v: number }>, now = Date.now()) {
  if (!points.length) return;
  const ref = refs.metrics(orgId).doc(id);
  await firestore().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const m = snap.data() as Metric;
    const latest = points.reduce((a, b) => (b.t >= a.t ? b : a));
    const newer = !m.lastAt || latest.t >= m.lastAt;
    tx.update(ref, {
      series: addPoints(m.series ?? emptySeries(), points, now),
      ...(newer ? { lastValue: latest.v, lastAt: latest.t } : {}),
      updatedAt: now,
    });
  });
}

/** Metric ids the org's plan covers (the oldest first, after a downgrade). */
export async function metricsWithinPlan(orgId: string): Promise<Set<string>> {
  const e = await getEntitlements(orgId);
  const all = await refs.metrics(orgId).select("createdAt").get();
  return shownMetrics(e, all.docs.map((d) => ({ id: d.id, createdAt: (d.data().createdAt as number) ?? 0 })));
}
