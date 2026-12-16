import fs from "node:fs";
import type { ExpoConfig } from "expo/config";

/**
 * Firebase config files come from Firebase console → Project settings → Your apps
 * (iOS and Android apps with id com.systemvigil.app). They aren't secrets, but EAS
 * can also supply them as file env vars (GOOGLE_SERVICES_PLIST / GOOGLE_SERVICES_JSON).
 */
const IOS_FILE = process.env.GOOGLE_SERVICES_PLIST ?? "./firebase/GoogleService-Info.plist";
const ANDROID_FILE = process.env.GOOGLE_SERVICES_JSON ?? "./firebase/google-services.json";

/** Google sign-in on iOS needs the reversed client id from the plist as a URL scheme. */
function iosUrlScheme(): string {
  if (process.env.GOOGLE_IOS_URL_SCHEME) return process.env.GOOGLE_IOS_URL_SCHEME;
  try {
    const plist = fs.readFileSync(IOS_FILE, "utf8");
    const m = plist.match(/<key>REVERSED_CLIENT_ID<\/key>\s*<string>([^<]+)<\/string>/);
    if (m) return m[1]!;
  } catch {
    // Not added yet.
  }
  return "com.googleusercontent.apps.placeholder";
}

const exists = (p: string) => fs.existsSync(p);

/** Google sign-in hands Firebase an ID token minted for the web OAuth client (type 3 in google-services.json). */
function googleWebClientId(): string {
  if (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID) return process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  try {
    const json = JSON.parse(fs.readFileSync(ANDROID_FILE, "utf8")) as { client?: { oauth_client?: { client_id: string; client_type: number }[] }[] };
    for (const c of json.client ?? []) for (const o of c.oauth_client ?? []) if (o.client_type === 3) return o.client_id;
  } catch {
    // Not added yet.
  }
  return "";
}

/** Expo project "systemvigil" on the "paintpile" account (expo.dev → project → Overview shows the ID). */
const EAS_PROJECT_ID = process.env.EAS_PROJECT_ID ?? "825f97ca-a927-4a6b-bba3-771481ab6d97";

const config: ExpoConfig = {
  name: "System Vigil",
  slug: "systemvigil",
  owner: "paintpile",
  scheme: "systemvigil",
  version: "0.1.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  ios: {
    bundleIdentifier: "com.systemvigil.app",
    supportsTablet: true,
    usesAppleSignIn: true,
    ...(exists(IOS_FILE) ? { googleServicesFile: IOS_FILE } : {}),
    infoPlist: { ITSAppUsesNonExemptEncryption: false },
  },
  android: {
    package: "com.systemvigil.app",
    adaptiveIcon: {
      backgroundColor: "#4f46e5",
      foregroundImage: "./assets/android-icon-foreground.png",
      backgroundImage: "./assets/android-icon-background.png",
      monochromeImage: "./assets/android-icon-monochrome.png",
    },
    ...(exists(ANDROID_FILE) ? { googleServicesFile: ANDROID_FILE } : {}),
  },
  plugins: [
    "expo-router",
    "expo-dev-client",
    "expo-apple-authentication",
    "@react-native-firebase/app",
    "@react-native-firebase/auth",
    "@react-native-firebase/messaging",
    ["@react-native-google-signin/google-signin", { iosUrlScheme: iosUrlScheme() }],
    // React Native Firebase needs static frameworks on iOS.
    ["expo-build-properties", { ios: { useFrameworks: "static" } }],
  ],
  experiments: { typedRoutes: true },
  extra: {
    ...(EAS_PROJECT_ID ? { eas: { projectId: EAS_PROJECT_ID } } : {}),
    googleWebClientId: googleWebClientId(),
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "https://systemvigil--systemvigil-61416.us-east4.hosted.app",
  },
};

export default config;
