"use client";
import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";

let auth: Auth | undefined;

export function clientAuth(): Auth {
  if (auth) return auth;
  const config = JSON.parse(process.env.NEXT_PUBLIC_FIREBASE_CONFIG || "{}");
  const app = getApps()[0] ?? initializeApp(config);
  auth = getAuth(app);
  if (process.env.NEXT_PUBLIC_USE_EMULATORS === "1") {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  return auth;
}
