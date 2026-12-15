import { useColorScheme } from "react-native";
import type { ComponentStatus, IncidentImpact, IncidentStatus } from "@systemvigil/core";

export const brand = "#4f46e5";

export const STATUS_COLOR: Record<ComponentStatus, string> = {
  operational: "#16a34a",
  degraded: "#ca8a04",
  partial_outage: "#ea580c",
  major_outage: "#dc2626",
  maintenance: "#2563eb",
};

export const IMPACT_COLOR: Record<IncidentImpact, string> = {
  none: "#64748b",
  minor: "#ca8a04",
  major: "#ea580c",
  critical: "#dc2626",
};

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  investigating: "Investigating",
  identified: "Identified",
  monitoring: "Monitoring",
  resolved: "Resolved",
};

const light = { bg: "#f8fafc", card: "#ffffff", text: "#0f172a", muted: "#64748b", border: "#e2e8f0", subtle: "#f1f5f9" };
const dark = { bg: "#020617", card: "#0f172a", text: "#f1f5f9", muted: "#94a3b8", border: "#1e293b", subtle: "#1e293b" };
export type Palette = typeof light;

export function usePalette(): Palette {
  return useColorScheme() === "dark" ? dark : light;
}
