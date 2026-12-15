import { Stack } from "expo-router";
import { brand, usePalette } from "@/theme";

export default function AppLayout() {
  const p = usePalette();
  return (
    <Stack
      screenOptions={{
        headerTintColor: brand,
        headerStyle: { backgroundColor: p.bg },
        headerTitleStyle: { color: p.text },
        contentStyle: { backgroundColor: p.bg },
        headerBackButtonDisplayMode: "minimal",
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="incident/[id]" options={{ title: "Incident" }} />
      <Stack.Screen name="maintenance/[id]" options={{ title: "Maintenance" }} />
    </Stack>
  );
}
