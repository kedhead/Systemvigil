import type { NextConfig } from "next";

// Firebase App Hosting injects FIREBASE_WEBAPP_CONFIG at build time; expose it
// to the browser bundle. Locally, set NEXT_PUBLIC_FIREBASE_CONFIG or use the emulators.
const webConfig = process.env.NEXT_PUBLIC_FIREBASE_CONFIG || process.env.FIREBASE_WEBAPP_CONFIG || "";

let firebaseAuthHost = "";
try {
  const projectId = webConfig ? (JSON.parse(webConfig) as { projectId?: string }).projectId : undefined;
  if (projectId) firebaseAuthHost = `https://${projectId}.firebaseapp.com`;
} catch {
  // Bad JSON: leave the auth proxy off.
}

const nextConfig: NextConfig = {
  transpilePackages: ["@systemvigil/core", "@systemvigil/db"],
  serverExternalPackages: ["firebase-admin"],
  env: {
    NEXT_PUBLIC_FIREBASE_CONFIG: webConfig,
    NEXT_PUBLIC_AUTH_SAME_ORIGIN: process.env.NEXT_PUBLIC_AUTH_SAME_ORIGIN || process.env.AUTH_SAME_ORIGIN || "",
  },
  // Serve Firebase's sign-in handler from our own domain, so redirect sign-in
  // works in browsers that block third-party storage (Safari, Firefox, Chrome).
  // https://firebase.google.com/docs/auth/web/redirect-best-practices (option 3)
  async rewrites() {
    if (!firebaseAuthHost) return [];
    return [
      { source: "/__/auth/:path*", destination: `${firebaseAuthHost}/__/auth/:path*` },
      { source: "/__/firebase/:path*", destination: `${firebaseAuthHost}/__/firebase/:path*` },
    ];
  },
};

export default nextConfig;
