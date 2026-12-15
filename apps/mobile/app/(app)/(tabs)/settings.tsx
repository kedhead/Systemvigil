import { Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import Constants from "expo-constants";
import { API_URL } from "@/config";
import { useMe } from "@/session";
import { signOut } from "@/signin";
import { usePalette } from "@/theme";
import { Button, Card, Muted, SectionTitle } from "@/ui";

function Row({ label, value }: { label: string; value: string }) {
  const p = usePalette();
  return (
    <View style={styles.row}>
      <Text style={{ color: p.text, fontSize: 15 }}>{label}</Text>
      <Muted style={{ flexShrink: 1, textAlign: "right" }}>{value}</Muted>
    </View>
  );
}

const PLAN: Record<string, string> = { poc: "Early access", free: "Free", starter: "Starter", pro: "Pro" };

export default function Settings() {
  const me = useMe();
  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
      <SectionTitle>Account</SectionTitle>
      <Card>
        <Row label="Signed in as" value={me.email} />
        <Row label="Organization" value={me.org.name} />
        <Row label="Role" value={me.role[0]!.toUpperCase() + me.role.slice(1)} />
        {/* Plan is shown as plain text only: no upgrade links in the app. */}
        <Row label="Plan" value={PLAN[me.org.plan] ?? me.org.plan} />
      </Card>

      <SectionTitle>Alerts</SectionTitle>
      <Card>
        <Muted>Push alerts for this phone arrive in the next update. Until then, manage your alert rules on the website.</Muted>
        <View style={{ marginTop: 12 }}>
          <Button label="Open My alerts on the web" kind="secondary" onPress={() => Linking.openURL(`${API_URL}/dashboard/alerts`)} />
        </View>
      </Card>

      <View style={{ marginTop: 24 }}>
        <Button label="Sign out" kind="secondary" onPress={() => void signOut()} />
      </View>
      <Muted style={{ textAlign: "center", marginTop: 16, fontSize: 12 }}>System Vigil {Constants.expoConfig?.version}</Muted>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 8 },
});
