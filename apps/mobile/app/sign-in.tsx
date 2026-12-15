import { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as AppleAuthentication from "expo-apple-authentication";
import { authErrorText, signInWithApple, signInWithEmail, signInWithGoogle } from "@/signin";
import { brand, usePalette } from "@/theme";
import { Button, ErrorNote, Muted } from "@/ui";

export default function SignIn() {
  const p = usePalette();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"google" | "apple" | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "google" | "apple" | "email", fn: () => Promise<unknown>) {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(authErrorText(e));
    } finally {
      setBusy(null);
    }
  }

  const input = [styles.input, { color: p.text, borderColor: p.border, backgroundColor: p.card }];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: p.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.wrap}>
        <View style={styles.logo}>
          <View style={styles.mark}><Text style={{ color: "#fff", fontSize: 26, fontWeight: "800" }}>V</Text></View>
          <Text style={[styles.title, { color: p.text }]}>System Vigil</Text>
          <Muted>Live status and alerts for your team</Muted>
        </View>

        {error && <ErrorNote message={error} />}

        <View style={{ gap: 10 }}>
          <Button label="Continue with Google" kind="secondary" busy={busy === "google"} onPress={() => run("google", signInWithGoogle)} />
          {Platform.OS === "ios" && (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={12}
              style={{ height: 48 }}
              onPress={() => run("apple", signInWithApple)}
            />
          )}
        </View>

        <View style={styles.or}>
          <View style={[styles.rule, { backgroundColor: p.border }]} />
          <Muted>or</Muted>
          <View style={[styles.rule, { backgroundColor: p.border }]} />
        </View>

        <View style={{ gap: 10 }}>
          <TextInput style={input} placeholder="Email" placeholderTextColor={p.muted} autoCapitalize="none" autoComplete="email" keyboardType="email-address" value={email} onChangeText={setEmail} />
          <TextInput style={input} placeholder="Password" placeholderTextColor={p.muted} secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} />
          <Button label="Sign in" busy={busy === "email"} disabled={!email || !password} onPress={() => run("email", () => signInWithEmail(email, password))} />
        </View>

        <Muted style={{ textAlign: "center", marginTop: 20 }}>New to System Vigil? Create your account on the website first.</Muted>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, justifyContent: "center", padding: 24 },
  logo: { alignItems: "center", marginBottom: 28, gap: 6 },
  mark: { width: 56, height: 56, borderRadius: 16, backgroundColor: brand, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  title: { fontSize: 26, fontWeight: "800" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 16 },
  or: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 18 },
  rule: { flex: 1, height: StyleSheet.hairlineWidth },
});
