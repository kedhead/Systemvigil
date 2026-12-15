"use client";
import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";

let auth: Auth | undefined;

export function clientAuth(): Auth {
  if (auth) return auth;
  const config = JSON.parse(process.env.NEXT_PUBLIC_FIREBASE_CONFIG || "{}");
  // Safari and other browsers that partition third-party storage break the
  // redirect sign-in flow when authDomain is <project>.firebaseapp.com. With
  // NEXT_PUBLIC_AUTH_SAME_ORIGIN=1, the auth handler is served from our own
  // origin (next.config.ts proxies /__/auth/* to Firebase), so it is first-party.
  if (process.env.NEXT_PUBLIC_AUTH_SAME_ORIGIN === "1" && typeof window !== "undefined") {
    config.authDomain = window.location.host;
  }
  const app = getApps()[0] ?? initializeApp(config);
  auth = getAuth(app);
  if (process.env.NEXT_PUBLIC_USE_EMULATORS === "1") {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  }
  return auth;
}
