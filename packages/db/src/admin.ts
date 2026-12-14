import { getApps, initializeApp, applicationDefault, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

let app: App | undefined;
let db: Firestore | undefined;

function projectId(): string | undefined {
  return process.env.FIREBASE_PROJECT_ID || process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
}

export function adminApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) return (app = existing);
  const usingEmulator = !!process.env.FIRESTORE_EMULATOR_HOST;
  app = initializeApp(
    usingEmulator
      ? { projectId: projectId() ?? "demo-systemvigil" }
      : { credential: applicationDefault(), projectId: projectId() },
  );
  return app;
}

// Next.js can load this module more than once per process (one copy per
// bundle), so remember the configured instance on globalThis.
const g = globalThis as { __svFirestore?: Firestore };

export function firestore(): Firestore {
  if (db) return db;
  if (g.__svFirestore) return (db = g.__svFirestore);
  db = getFirestore(adminApp());
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch {
    // Already configured by another copy of this module.
  }
  g.__svFirestore = db;
  return db;
}

export function adminAuth() {
  return getAuth(adminApp());
}
