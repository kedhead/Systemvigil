import { describe, expect, it } from "vitest";
import { canChangeRole, canRemove, inviteInputSchema, inviteIsOpen } from "./members";

describe("roles", () => {
  it("lets admins manage members and admins but not owners", () => {
    expect(canChangeRole("admin", "member", "admin", 1)).toBeNull();
    expect(canChangeRole("admin", "admin", "member", 1)).toBeNull();
    expect(canChangeRole("admin", "member", "owner", 1)).toMatch(/Only an owner/);
    expect(canChangeRole("admin", "owner", "member", 2)).toMatch(/Only an owner/);
    expect(canChangeRole("member", "member", "admin", 1)).toMatch(/Only owners and admins/);
  });

  it("never leaves an org without an owner", () => {
    expect(canChangeRole("owner", "owner", "admin", 1)).toMatch(/needs an owner/);
    expect(canChangeRole("owner", "owner", "admin", 2)).toBeNull();
    expect(canRemove("owner", "owner", true, 1)).toMatch(/only owner/);
    expect(canRemove("owner", "owner", false, 2)).toBeNull();
  });

  it("lets anyone leave, and only owners/admins remove others", () => {
    expect(canRemove("member", "member", true, 1)).toBeNull();
    expect(canRemove("member", "admin", false, 1)).toMatch(/Only owners and admins/);
    expect(canRemove("admin", "member", false, 1)).toBeNull();
    expect(canRemove("admin", "owner", false, 2)).toMatch(/Only an owner/);
  });
});

describe("invites", () => {
  it("normalizes the email and only allows admin/member", () => {
    expect(inviteInputSchema.parse({ email: " Ann@Acme.COM ", role: "admin" }).email).toBe("ann@acme.com");
    expect(() => inviteInputSchema.parse({ email: "ann@acme.com", role: "owner" })).toThrow();
  });

  it("is open until accepted or expired", () => {
    expect(inviteIsOpen({ acceptedAt: null, expiresAt: 10 }, 5)).toBe(true);
    expect(inviteIsOpen({ acceptedAt: null, expiresAt: 10 }, 10)).toBe(false);
    expect(inviteIsOpen({ acceptedAt: 3, expiresAt: 10 }, 5)).toBe(false);
  });
});
