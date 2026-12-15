import { Platform } from "react-native";
import * as AppleAuthentication from "expo-apple-authentication";
import * as Crypto from "expo-crypto";
import { AppleAuthProvider, GoogleAuthProvider, signInWithCredential, signInWithEmailAndPassword, signOut as fbSignOut } from "@react-native-firebase/auth";
import { GoogleSignin, isCancelledResponse, isSuccessResponse } from "@react-native-google-signin/google-signin";
import { GOOGLE_WEB_CLIENT_ID } from "./config";
import { auth } from "./firebase";

let configured = false;
function configureGoogle() {
  if (configured) return;
  GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID || undefined });
  configured = true;
}

/** Native Google sheet, then Firebase. Returns false if the person backed out. */
export async function signInWithGoogle(): Promise<boolean> {
  configureGoogle();
  if (Platform.OS === "android") await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (isCancelledResponse(res) || !isSuccessResponse(res)) return false;
  const idToken = res.data.idToken;
  if (!idToken) throw new Error("Google didn't return a token. Check the web client id in the Firebase config.");
  await signInWithCredential(auth(), GoogleAuthProvider.credential(idToken));
  return true;
}

/** Sign in with Apple (iOS). Firebase checks the hashed nonce. */
export async function signInWithApple(): Promise<boolean> {
  const rawNonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL, AppleAuthentication.AppleAuthenticationScope.FULL_NAME],
      nonce: hashed,
    });
    if (!cred.identityToken) throw new Error("Apple didn't return a token.");
    await signInWithCredential(auth(), AppleAuthProvider.credential(cred.identityToken, rawNonce));
    return true;
  } catch (e) {
    if ((e as { code?: string }).code === "ERR_REQUEST_CANCELED") return false;
    throw e;
  }
}

export async function signInWithEmail(email: string, password: string) {
  await signInWithEmailAndPassword(auth(), email.trim(), password);
}

export async function signOut() {
  try {
    configureGoogle();
    await GoogleSignin.signOut();
  } catch {
    // Not signed in with Google.
  }
  await fbSignOut(auth());
}

/** Friendlier text for Firebase auth errors. */
export function authErrorText(e: unknown): string {
  const code = (e as { code?: string }).code ?? "";
  if (code.includes("invalid-credential") || code.includes("wrong-password") || code.includes("user-not-found")) return "That email and password don't match.";
  if (code.includes("too-many-requests")) return "Too many tries. Wait a minute and try again.";
  if (code.includes("network")) return "No connection. Check your network and try again.";
  if (code.includes("account-exists-with-different-credential")) return "This email already signs in another way. Try Google or email instead.";
  return e instanceof Error ? e.message : "Sign-in failed.";
}
