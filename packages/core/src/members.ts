import { z } from "zod";
import type { Role } from "./types";

export const INVITE_TTL_DAYS = 7;
export const INVITABLE_ROLES = ["admin", "member"] as const satisfies readonly Role[];

export const inviteInputSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
  role: z.enum(INVITABLE_ROLES),
});

export interface Invite {
  id: string;
  orgId: string;
  email: string;
  role: Role;
  /** sha256 of the link token. The token itself is only ever in the email. */
  tokenHash: string;
  invitedByUid: string;
  invitedByEmail: string;
  createdAt: number;
  expiresAt: number;
  acceptedAt?: number | null;
  acceptedByUid?: string | null;
}

export const ROLE_LABELS: Record<Role, string> = { owner: "Owner", admin: "Admin", member: "Member" };
export const ROLE_HELP: Record<Role, string> = {
  owner: "Everything, including billing and managing owners.",
  admin: "Manage the page, incidents, subscribers and members.",
  member: "Read the dashboard and set personal alerts.",
};

export function inviteIsOpen(i: Pick<Invite, "acceptedAt" | "expiresAt">, now: number): boolean {
  return !i.acceptedAt && i.expiresAt > now;
}

/** Owners can do anything. Admins manage members and admins, never owners. */
export function canChangeRole(actor: Role, target: Role, next: Role, ownerCount: number): string | null {
  if (actor === "member") return "Only owners and admins can change roles.";
  if (actor === "admin" && (target === "owner" || next === "owner")) return "Only an owner can change who is an owner.";
  if (target === "owner" && next !== "owner" && ownerCount <= 1) return "Every organization needs an owner. Make someone else an owner first.";
  return null;
}

export function canRemove(actor: Role, target: Role, self: boolean, ownerCount: number): string | null {
  if (target === "owner" && ownerCount <= 1) return self ? "You're the only owner. Make someone else an owner before you leave." : "Every organization needs an owner.";
  if (self) return null;
  if (actor === "member") return "Only owners and admins can remove people.";
  if (actor === "admin" && target === "owner") return "Only an owner can remove an owner.";
  return null;
}
