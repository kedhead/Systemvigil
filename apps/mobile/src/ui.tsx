import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { STATUS_LABELS, type ComponentStatus, type IncidentImpact } from "@systemvigil/core";
import { brand, IMPACT_COLOR, STATUS_COLOR, usePalette } from "./theme";

export function Card({ children, style, onPress }: { children: ReactNode; style?: ViewStyle; onPress?: () => void }) {
  const p = usePalette();
  const box = [styles.card, { backgroundColor: p.card, borderColor: p.border }, style];
  if (!onPress) return <View style={box}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [...box, pressed && { opacity: 0.7 }]}>
      {children}
    </Pressable>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  const p = usePalette();
  return <Text style={[styles.section, { color: p.muted }]}>{children}</Text>;
}

export function Dot({ status, size = 10 }: { status: ComponentStatus; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: STATUS_COLOR[status] }} />;
}

export function StatusText({ status }: { status: ComponentStatus }) {
  return <Text style={{ color: STATUS_COLOR[status], fontWeight: "600", fontSize: 13 }}>{STATUS_LABELS[status]}</Text>;
}

export function Pill({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: `${color}1f` }]}>
      <Text style={{ color, fontSize: 12, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

export function ImpactPill({ impact }: { impact: IncidentImpact }) {
  return <Pill label={impact === "none" ? "No impact" : `${impact[0]!.toUpperCase()}${impact.slice(1)} impact`} color={IMPACT_COLOR[impact]} />;
}

export function Muted({ children, style }: { children: ReactNode; style?: object }) {
  const p = usePalette();
  return <Text style={[{ color: p.muted, fontSize: 13 }, style]}>{children}</Text>;
}

export function Body({ children, style }: { children: ReactNode; style?: object }) {
  const p = usePalette();
  return <Text style={[{ color: p.text, fontSize: 15, lineHeight: 21 }, style]}>{children}</Text>;
}

export function Button({ label, onPress, kind = "primary", busy, disabled }: { label: string; onPress: () => void; kind?: "primary" | "secondary" | "danger"; busy?: boolean; disabled?: boolean }) {
  const p = usePalette();
  const bg = kind === "primary" ? brand : kind === "danger" ? "#dc2626" : p.card;
  const fg = kind === "secondary" ? p.text : "#fff";
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, borderColor: kind === "secondary" ? p.border : bg, opacity: pressed || disabled ? 0.6 : 1 }]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={{ color: fg, fontWeight: "600", fontSize: 16 }}>{label}</Text>}
    </Pressable>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={brand} />
    </View>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <View style={styles.error}>
      <Text style={{ color: "#b91c1c", fontSize: 13 }}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 14 },
  section: { fontSize: 12, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", marginTop: 18, marginBottom: 8, marginLeft: 4 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" },
  button: { borderRadius: 12, borderWidth: 1, paddingVertical: 13, alignItems: "center", justifyContent: "center" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  error: { backgroundColor: "#fef2f2", borderRadius: 10, padding: 10, marginVertical: 8 },
});
