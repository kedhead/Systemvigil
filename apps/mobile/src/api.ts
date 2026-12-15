import { getIdToken } from "@react-native-firebase/auth";
import { API_URL } from "./config";
import { auth } from "./firebase";

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

/** Call the web app's /api/app routes with the signed-in user's Firebase ID token. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const user = auth().currentUser;
  if (!user) throw new ApiError("Not signed in", 401);
  const token = await getIdToken(user);
  const res = await fetch(`${API_URL}/api/app${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) throw new ApiError(data.error ?? `Request failed (${res.status})`, res.status, data.code);
  return data as T;
}

/** GET /api/app/me */
export interface Me {
  uid: string;
  email: string;
  role: "owner" | "admin" | "member";
  org: { id: string; name: string; plan: string; push: boolean };
  page: { id: string; name: string; slug: string; brandColor: string; logoUrl: string | null };
  prefs: { teamPush: boolean; mutedTeamIds: string[] };
}
