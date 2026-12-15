import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { overallStatus, STATUS_LABELS, type Component, type Incident, type Maintenance } from "@systemvigil/core";
import { useActiveMaintenances, useComponents, useGroups, useOpenIncidents, useRecentIncidents } from "@/live";
import { useMe, useSession } from "@/session";
import { INCIDENT_STATUS_LABEL, STATUS_COLOR, usePalette } from "@/theme";
import { ago, windowText } from "@/time";
import { Card, Dot, ErrorNote, ImpactPill, Loading, Muted, Pill, SectionTitle, StatusText } from "@/ui";

const BANNER: Record<string, string> = {
  operational: "All systems operational",
  degraded: "Some systems are degraded",
  partial_outage: "Partial outage",
  major_outage: "Major outage",
  maintenance: "Maintenance in progress",
};

function IncidentCard({ i }: { i: Incident }) {
  const p = usePalette();
  const last = [...i.updates].sort((a, b) => b.createdAt - a.createdAt)[0];
  return (
    <Card onPress={() => router.push(`/incident/${i.id}`)} style={{ marginBottom: 10 }}>
      <View style={styles.rowWrap}>
        <ImpactPill impact={i.impact} />
        <Pill label={INCIDENT_STATUS_LABEL[i.status]} color={p.muted} />
        {i.internal && <Pill label="Internal" color="#7c3aed" />}
      </View>
      <Text style={[styles.cardTitle, { color: p.text }]}>{i.title}</Text>
      {last?.message ? <Muted style={{ marginTop: 2 }} >{last.message.length > 140 ? `${last.message.slice(0, 139)}…` : last.message}</Muted> : null}
      <Muted style={{ marginTop: 6, fontSize: 12 }}>Updated {ago(i.updatedAt)}</Muted>
    </Card>
  );
}

function MaintenanceCard({ m }: { m: Maintenance }) {
  const p = usePalette();
  return (
    <Card onPress={() => router.push(`/maintenance/${m.id}`)} style={{ marginBottom: 10 }}>
      <View style={styles.rowWrap}>
        <Pill label={m.status === "in_progress" ? "In progress" : "Scheduled"} color={STATUS_COLOR.maintenance} />
        {m.internal && <Pill label="Internal" color="#7c3aed" />}
      </View>
      <Text style={[styles.cardTitle, { color: p.text }]}>{m.title}</Text>
      <Muted style={{ marginTop: 2 }}>{windowText(m.scheduledStart, m.scheduledEnd)}</Muted>
    </Card>
  );
}

export default function Status() {
  const p = usePalette();
  const me = useMe();
  const { refresh } = useSession();
  const comps = useComponents();
  const groups = useGroups();
  const open = useOpenIncidents();
  const recent = useRecentIncidents(8);
  const maint = useActiveMaintenances();
  const [refreshing, setRefreshing] = useState(false);

  const overall = overallStatus(comps.data.map((c) => c.status));
  const grouped = useMemo(() => {
    const byGroup = new Map<string | null, Component[]>();
    for (const c of comps.data) {
      const g = c.groupId && groups.data.some((x) => x.id === c.groupId) ? c.groupId : null;
      byGroup.set(g, [...(byGroup.get(g) ?? []), c]);
    }
    return [
      ...(byGroup.get(null)?.length ? [{ id: "none", name: null as string | null, items: byGroup.get(null)! }] : []),
      ...groups.data.filter((g) => byGroup.get(g.id)?.length).map((g) => ({ id: g.id, name: g.name as string | null, items: byGroup.get(g.id)! })),
    ];
  }, [comps.data, groups.data]);

  if (comps.loading) return <Loading />;
  const openSorted = [...open.data].sort((a, b) => b.createdAt - a.createdAt);
  const resolved = recent.data.filter((i) => i.status === "resolved").slice(0, 5);
  const maints = [...maint.data].sort((a, b) => a.scheduledStart - b.scheduledStart);
  const error = comps.error ?? open.error ?? maint.error;

  return (
    <ScrollView
      contentContainerStyle={styles.wrap}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await refresh(); setRefreshing(false); }} />}
    >
      <Muted style={{ marginLeft: 4 }}>{me.org.name} · {me.page.name}</Muted>
      <View style={[styles.banner, { backgroundColor: STATUS_COLOR[overall] }]}>
        <Text style={styles.bannerText}>{BANNER[overall] ?? STATUS_LABELS[overall]}</Text>
        <Text style={styles.bannerSub}>{openSorted.length ? `${openSorted.length} open incident${openSorted.length === 1 ? "" : "s"}` : "No open incidents"}</Text>
      </View>
      {error && <ErrorNote message={error} />}

      {openSorted.length > 0 && <SectionTitle>Open incidents</SectionTitle>}
      {openSorted.map((i) => <IncidentCard key={i.id} i={i} />)}

      {maints.length > 0 && <SectionTitle>Maintenance</SectionTitle>}
      {maints.map((m) => <MaintenanceCard key={m.id} m={m} />)}

      <SectionTitle>Components</SectionTitle>
      <Card style={{ paddingVertical: 4 }}>
        {grouped.length === 0 && <Muted style={{ paddingVertical: 10 }}>No components yet. Add them on the website.</Muted>}
        {grouped.map((g, gi) => (
          <View key={g.id}>
            {g.name && <Text style={[styles.group, { color: p.muted, borderTopWidth: gi ? StyleSheet.hairlineWidth : 0, borderColor: p.border }]}>{g.name}</Text>}
            {g.items.map((c) => (
              <View key={c.id} style={styles.compRow}>
                <Dot status={c.status} />
                <Text style={[styles.compName, { color: p.text }]} numberOfLines={1}>{c.name}</Text>
                <StatusText status={c.status} />
              </View>
            ))}
          </View>
        ))}
      </Card>

      {resolved.length > 0 && <SectionTitle>Recently resolved</SectionTitle>}
      {resolved.map((i) => (
        <Card key={i.id} onPress={() => router.push(`/incident/${i.id}`)} style={{ marginBottom: 8 }}>
          <Text style={[styles.compName, { color: p.text }]}>{i.title}</Text>
          <Muted style={{ fontSize: 12, marginTop: 2 }}>Resolved {ago(i.resolvedAt ?? i.updatedAt)}</Muted>
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, paddingBottom: 40 },
  banner: { borderRadius: 16, padding: 18, marginTop: 8 },
  bannerText: { color: "#fff", fontSize: 20, fontWeight: "800" },
  bannerSub: { color: "#ffffffd9", marginTop: 4, fontSize: 14 },
  rowWrap: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cardTitle: { fontSize: 16, fontWeight: "700", marginTop: 8 },
  group: { fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, paddingTop: 12, paddingBottom: 4 },
  compRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  compName: { flex: 1, fontSize: 15, fontWeight: "500" },
});
