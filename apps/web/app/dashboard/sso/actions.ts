"use server";
import { revalidatePath } from "next/cache";
import { normalizeSsoDomain, parseOidc, parseSaml } from "@systemvigil/core";
import { addSsoDomain, checkSsoDomains, removeSsoDomain, saveSsoProvider, setSsoState } from "@systemvigil/db";
import { requireEditor } from "@/lib/session";
import { attempt, audit, bool, str } from "@/lib/actions-util";
import type { ActionResult } from "@/components/action-form";

async function owner() {
  const s = await requireEditor();
  if (s.role !== "owner") throw new Error("Only owners can change single sign-on");
  return s;
}

export async function saveProvider(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await owner();
    const protocol = str(fd, "protocol") === "oidc" ? "oidc" : "saml";
    if (protocol === "saml") {
      const saml = parseSaml({ idpEntityId: str(fd, "idpEntityId"), ssoUrl: str(fd, "ssoUrl"), certificate: String(fd.get("certificate") ?? "") });
      await saveSsoProvider(s.orgId, { protocol, saml });
    } else {
      const oidc = parseOidc({ issuer: str(fd, "issuer"), clientId: str(fd, "clientId") });
      await saveSsoProvider(s.orgId, { protocol, oidc, clientSecret: str(fd, "clientSecret") || undefined });
    }
    await audit(s, "sso.provider_saved", { type: "org", id: s.orgId, name: protocol.toUpperCase() });
    revalidatePath("/dashboard/sso");
    return "Identity provider saved";
  });
}

export async function addDomain(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await owner();
    const domain = normalizeSsoDomain(str(fd, "domain"));
    await addSsoDomain(s.orgId, domain);
    await audit(s, "sso.domain_added", { type: "org", id: s.orgId, name: domain });
    revalidatePath("/dashboard/sso");
    return `Added ${domain}. Add the TXT record below, then press Check.`;
  });
}

export async function checkDomains(_: ActionResult, _fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await owner();
    const domains = await checkSsoDomains(s.orgId);
    const waiting = domains.filter((d) => !d.verified);
    revalidatePath("/dashboard/sso");
    return waiting.length ? `Still waiting for ${waiting.map((d) => d.domain).join(", ")}. DNS changes can take a few minutes.` : "All domains verified";
  });
}

export async function dropDomain(fd: FormData) {
  const s = await owner();
  const domain = str(fd, "domain");
  await removeSsoDomain(s.orgId, domain);
  await audit(s, "sso.domain_removed", { type: "org", id: s.orgId, name: domain });
  revalidatePath("/dashboard/sso");
}

export async function saveState(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return attempt(async () => {
    const s = await owner();
    const next = await setSsoState(s.orgId, { enabled: bool(fd, "enabled"), enforce: bool(fd, "enforce") });
    await audit(s, "sso.settings_changed", { type: "org", id: s.orgId }, { enabled: next.enabled, enforce: next.enforce });
    revalidatePath("/dashboard/sso");
    return next.enabled ? (next.enforce ? "SSO is on and required for everyone on your domains except owners" : "SSO is on") : "SSO is off";
  });
}
