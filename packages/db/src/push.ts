import { getMessaging, type MulticastMessage } from "firebase-admin/messaging";
import type { PushContent } from "@systemvigil/core";
import { adminApp } from "./admin";

export interface PushResult {
  /** One entry per token, in order. */
  results: { ok: boolean; error?: string; /** The token is dead and should be forgotten. */ stale?: boolean }[];
}

export interface PushSender {
  send(tokens: string[], content: PushContent): Promise<PushResult>;
}

/** Dev sender: prints pushes and keeps them so tests can read them. */
export class ConsolePushSender implements PushSender {
  static outbox: { tokens: string[]; content: PushContent }[] = [];
  async send(tokens: string[], content: PushContent): Promise<PushResult> {
    ConsolePushSender.outbox.push({ tokens, content });
    console.log(`[push] to=${tokens.length} device(s) title="${content.title}" body="${content.body}"`);
    return { results: tokens.map(() => ({ ok: true })) };
  }
}

const STALE_CODES = new Set(["messaging/registration-token-not-registered", "messaging/invalid-registration-token", "messaging/invalid-argument"]);

/** Firebase Cloud Messaging. iOS goes through the APNs key uploaded in the Firebase console. */
export class FcmPushSender implements PushSender {
  async send(tokens: string[], content: PushContent): Promise<PushResult> {
    const results: PushResult["results"] = [];
    // FCM takes at most 500 tokens per multicast.
    for (let i = 0; i < tokens.length; i += 500) {
      const batch = tokens.slice(i, i + 500);
      const msg: MulticastMessage = {
        tokens: batch,
        notification: { title: content.title, body: content.body },
        data: content.data,
        android: {
          priority: "high",
          notification: { channelId: content.urgent ? "critical" : "alerts", sound: "default" },
        },
        apns: {
          headers: { "apns-priority": "10" },
          payload: {
            aps: {
              sound: "default",
              "thread-id": content.data.id,
              ...(content.urgent ? { "interruption-level": "time-sensitive" } : {}),
            },
          },
        },
      };
      const res = await getMessaging(adminApp()).sendEachForMulticast(msg);
      for (const r of res.responses) {
        const code = r.error?.code;
        results.push(r.success ? { ok: true } : { ok: false, error: r.error?.message ?? code ?? "unknown", stale: !!code && STALE_CODES.has(code) });
      }
    }
    return { results };
  }
}

let sender: PushSender | undefined;
/** FCM in production; console when PUSH_MODE=console or running on the emulator. */
export function getPushSender(): PushSender {
  if (sender) return sender;
  const consoleMode = process.env.PUSH_MODE === "console" || (!!process.env.FIRESTORE_EMULATOR_HOST && process.env.PUSH_MODE !== "fcm");
  sender = consoleMode ? new ConsolePushSender() : new FcmPushSender();
  return sender;
}
export function setPushSender(s: PushSender) {
  sender = s;
}
