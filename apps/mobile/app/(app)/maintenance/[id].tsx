import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useComponents, useMaintenance } from "@/live";
import { STATUS_COLOR, usePalette } from "@/theme";
import { Timeline } from "@/timeline";
import { windowText } from "@/time";
import { Body, Card, Loading, Muted, Pill, SectionTitle } from "@/ui";

const LABEL: Record<string, string> = { scheduled: "Scheduled", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" };

export default function MaintenanceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = usePalette();
  const res = useMaintenance(id);
  const comps = useComponents();
  if (res.loading) return <Loading />;
  const m = res.data;
  if (!m) return <View style={styles.wrap}><Muted>This maintenance was deleted.</Muted></View>;
  const names = m.componentIds.map((c) => comps.data.find((x) => x.id === c)?.name).filter(Boolean);
  return (
    <ScrollView contentContainerStyle={styles.wrap}>
      <View style={styles.pills}>
        <Pill label={LABEL[m.status] ?? m.status} color={STATUS_COLOR.maintenance} />
        {m.internal && <Pill label="Internal" color="#7c3aed" />}
        {m.autoStartEnd && <Pill label="Starts and ends on its own" color={p.muted} />}
      </View>
      <Text style={[styles.title, { color: p.text }]}>{m.title}</Text>
      <Muted>{windowText(m.scheduledStart, m.scheduledEnd)}</Muted>
      {names.length > 0 && <Muted style={{ marginTop: 4 }}>Affects {names.join(", ")}</Muted>}
      {!!m.description && <Body style={{ marginTop: 12 }}>{m.description}</Body>}
      {m.updates.length > 0 && (
        <>
          <SectionTitle>Updates</SectionTitle>
          <Card>
            <Timeline updates={m.updates} labels={LABEL} />
          </Card>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, paddingBottom: 40 },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  title: { fontSize: 22, fontWeight: "800", marginTop: 10, marginBottom: 4 },
});
