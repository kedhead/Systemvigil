import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useComponents, useIncident } from "@/live";
import { INCIDENT_STATUS_LABEL, usePalette } from "@/theme";
import { Timeline } from "@/timeline";
import { when } from "@/time";
import { Card, ImpactPill, Loading, Muted, Pill, SectionTitle } from "@/ui";

export default function IncidentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const inc = useIncident(id);
  const comps = useComponents();
  if (inc.loading) return <Loading />;
  const i = inc.data;
  if (!i) return <View style={styles.wrap}><Muted>This incident was deleted.</Muted></View>;
  const names = i.componentIds.map((c) => comps.data.find((x) => x.id === c)?.name).filter(Boolean);
  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <Stack.Screen options={{ title: i.status === "resolved" ? "Resolved incident" : "Incident" }} />
      <View style={styles.pills}>
        <ImpactPill impact={i.impact} />
        <Pill label={INCIDENT_STATUS_LABEL[i.status]} color={i.status === "resolved" ? "#16a34a" : p.muted} />
        {i.internal && <Pill label="Internal" color="#7c3aed" />}
        {i.autoCreatedByMonitorId && <Pill label="Opened by uptime check" color={p.muted} />}
      </View>
      <Text style={[styles.title, { color: p.text }]}>{i.title}</Text>
      <Muted>Started {when(i.createdAt)}{i.resolvedAt ? ` · resolved ${when(i.resolvedAt)}` : ""}</Muted>
      {names.length > 0 && <Muted style={{ marginTop: 4 }}>Affects {names.join(", ")}</Muted>}
      <SectionTitle>Updates</SectionTitle>
      <Card>
        <Timeline updates={i.updates} />
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, paddingBottom: 40 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  title: { fontSize: 22, fontWeight: "800", marginTop: 10, marginBottom: 4 },
});
