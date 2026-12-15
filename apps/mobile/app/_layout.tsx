import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SessionProvider, useSession } from "@/session";
import { Loading } from "@/ui";

function Root() {
  const { state } = useSession();
  if (state.status === "loading") return <Loading />;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={state.status === "ready"}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={state.status === "noOrg"}>
        <Stack.Screen name="no-org" />
      </Stack.Protected>
      <Stack.Protected guard={state.status === "signedOut"}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

export default function Layout() {
  return (
    <SessionProvider>
      <StatusBar style="auto" />
      <Root />
    </SessionProvider>
  );
}
