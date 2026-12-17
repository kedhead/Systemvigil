import type { AuditEntry } from "@systemvigil/core";
import { refs, withId } from "./refs";

/**
 * Add a line to the org's audit trail. Every plan records it, so the history
 * is already there when an org upgrades to a plan that shows it. Never throws:
 * a logging hiccup must not fail the change it describes.
 */
export async function recordAudit(orgId: string, entry: Omit<AuditEntry, "id" | "at"> & { at?: number }): Promise<void> {
  try {
    await refs.auditLog(orgId).add({ ...entry, at: entry.at ?? Date.now(), target: entry.target ?? null, details: entry.details ?? null });
  } catch (e) {
    console.error("[audit] failed to record", entry.action, e);
  }
}

export async function listAudit(orgId: string, opts: { before?: number; limit?: number; area?: string } = {}): Promise<AuditEntry[]> {
  let q = refs.auditLog(orgId).orderBy("at", "desc");
  if (opts.before) q = q.where("at", "<", opts.before);
  const snap = await q.limit(opts.limit ?? 100).get();
  return snap.docs.map((d) => withId<AuditEntry>(d));
}
