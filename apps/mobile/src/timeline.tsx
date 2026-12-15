import { StyleSheet, View } from "react-native";
import type { IncidentUpdate } from "@systemvigil/core";
import { INCIDENT_STATUS_LABEL, usePalette } from "./theme";
import { when } from "./time";
import { Body, Muted } from "./ui";

/** Newest first, like the web. Rich text shows as its plain-text version for now. */
export function Timeline({ updates, labels = INCIDENT_STATUS_LABEL as Record<string, string> }: { updates: IncidentUpdate[]; labels?: Record<string, string> }) {
  const p = usePalette();
  const sorted = [...updates].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <View>
      {sorted.map((u, i) => (
        <View key={u.id} style={styles.row}>
          <View style={styles.rail}>
            <View style={[styles.dot, { backgroundColor: i === 0 ? "#4f46e5" : p.border }]} />
            {i < sorted.length - 1 && <View style={[styles.line, { backgroundColor: p.border }]} />}
          </View>
          <View style={styles.content}>
            <Muted style={{ fontWeight: "600" }}>
              {labels[u.status] ?? u.status} · {when(u.createdAt)}
            </Muted>
            {!!u.message && <Body style={{ marginTop: 4 }}>{u.message}</Body>}
            {!!u.attachments?.length && <Muted style={{ marginTop: 4 }}>📎 {u.attachments.map((a) => a.name).join(", ")}</Muted>}
            {u.audience?.notifiedTeams?.length ? <Muted style={{ marginTop: 4, fontSize: 12 }}>Sent to {u.audience.notifiedTeams.join(", ")}</Muted> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  rail: { width: 20, alignItems: "center" },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 4 },
  line: { width: 2, flex: 1, marginTop: 4 },
  content: { flex: 1, paddingBottom: 18, paddingLeft: 6 },
});
