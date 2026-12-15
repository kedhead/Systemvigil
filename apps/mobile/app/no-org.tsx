import { useState } from "react";
import { Linking, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { API_URL } from "@/config";
import { useSession } from "@/session";
import { signOut } from "@/signin";
import { usePalette } from "@/theme";
import { Button, Muted } from "@/ui";

export default function NoOrg() {
  const p = usePalette();
  const { state, refresh } = useSession();
  const [busy, setBusy] = useState(false);
  const message = state.status === "noOrg" ? state.message : "";
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }}>
      <View style={styles.wrap}>
        <Text style={[styles.title, { color: p.text }]}>Almost there</Text>
        <Muted style={{ textAlign: "center" }}>{message}</Muted>
        <View style={{ gap: 10, alignSelf: "stretch", marginTop: 16 }}>
          <Button label="Try again" busy={busy} onPress={async () => { setBusy(true); await refresh(); setBusy(false); }} />
          <Button label="Open the website" kind="secondary" onPress={() => Linking.openURL(`${API_URL}/onboarding`)} />
          <Button label="Sign out" kind="secondary" onPress={() => void signOut()} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 8 },
  title: { fontSize: 22, fontWeight: "800" },
});
