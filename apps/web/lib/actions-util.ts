import type { ActionResult } from "@/components/action-form";
import { isRichDocEmpty, parseRichDoc, richToText } from "@systemvigil/core";
import { z } from "zod";
import { recordAudit } from "@systemvigil/db";

/** Run a server action body and turn thrown errors into form messages. */
export async function attempt(fn: () => Promise<string | void>): Promise<ActionResult> {
  try {
    const ok = await fn();
    return { ok: ok || undefined };
  } catch (e) {
    // Let Next.js redirects/notFound propagate.
    if (e && typeof e === "object" && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_")) throw e;
    if (e instanceof z.ZodError) return { error: e.issues.map((i) => `${i.path.join(".") || "Input"}: ${i.message}`).join(" · ") };
    return { error: e instanceof Error ? e.message : "Something went wrong" };
  }
}

export const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
export const bool = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "true";
export const list = (fd: FormData, k: string) => fd.getAll(k).map(String).filter(Boolean);
export const num = (fd: FormData, k: string) => Number(fd.get(k));

/** Read the AudiencePicker fields. */
export function audienceFrom(fd: FormData): { notify: boolean; audience: { subscribers: boolean; teams: "auto" | string[] } } {
  return {
    notify: bool(fd, "notify"),
    audience: {
      subscribers: bool(fd, "notifySubscribers"),
      teams: str(fd, "teamsMode") === "custom" ? list(fd, "teamIds") : "auto",
    },
  };
}

/** Read a RichEditor field: the doc, its plain text, and attached file ids. */
export function richFrom(fd: FormData, field: string, opts: { required?: string } = {}) {
  const body = parseRichDoc(str(fd, field));
  const empty = isRichDocEmpty(body);
  if (empty && opts.required) throw new Error(opts.required);
  const text = body && !empty ? richToText(body) || "See the attached image." : "";
  return { body: empty ? null : body, text, attachmentIds: list(fd, "attachmentIds") };
}

/** Record a dashboard change in the org's audit trail. */
export async function audit(
  s: { orgId: string; uid: string; email: string },
  action: string,
  target?: { type: string; id?: string; name?: string } | null,
  details?: Record<string, string | number | boolean | null> | null,
) {
  await recordAudit(s.orgId, { actorUid: s.uid, actorEmail: s.email, via: "dashboard", action, target, details });
}
