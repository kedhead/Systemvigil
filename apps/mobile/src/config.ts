import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; googleWebClientId?: string };

export const API_URL = (extra.apiUrl ?? "").replace(/\/$/, "");
export const GOOGLE_WEB_CLIENT_ID = extra.googleWebClientId ?? "";
