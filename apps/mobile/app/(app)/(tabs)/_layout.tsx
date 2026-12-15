import { Tabs } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { brand, usePalette } from "@/theme";

export default function TabsLayout() {
  const p = usePalette();
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: brand,
        tabBarStyle: { backgroundColor: p.card, borderTopColor: p.border },
        headerStyle: { backgroundColor: p.bg },
        headerTitleStyle: { color: p.text },
        sceneStyle: { backgroundColor: p.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Status", tabBarIcon: ({ color, size }) => <Ionicons name="pulse" color={color as string} size={size} /> }} />
      <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" color={color as string} size={size} /> }} />
    </Tabs>
  );
}
