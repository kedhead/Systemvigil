import type { NextConfig } from "next";

// Firebase App Hosting injects FIREBASE_WEBAPP_CONFIG at build time; expose it
// to the browser bundle. Locally, set NEXT_PUBLIC_FIREBASE_CONFIG or use the emulators.
const webConfig = process.env.NEXT_PUBLIC_FIREBASE_CONFIG || process.env.FIREBASE_WEBAPP_CONFIG || "";

const nextConfig: NextConfig = {
  transpilePackages: ["@systemvigil/core", "@systemvigil/db"],
  serverExternalPackages: ["firebase-admin"],
  env: { NEXT_PUBLIC_FIREBASE_CONFIG: webConfig },
};

export default nextConfig;
