"use client";
import { useState } from "react";
import { CopyField } from "@/components/copy-field";

type Saml = { idpEntityId: string; ssoUrl: string; certificate: string };
type Oidc = { issuer: string; clientId: string; hasSecret: boolean };

/** SAML or OIDC fields, plus what to paste into the identity provider. */
export function ProtocolFields({ initial, saml, oidc, sp, redirectUri }: { initial: "saml" | "oidc"; saml: Saml | null; oidc: Oidc | null; sp: { entityId: string; acsUrl: string } | null; redirectUri: string }) {
  const [p, setP] = useState(initial);
  return (
    <>
      <div className="flex gap-4 text-sm">
        {(["saml", "oidc"] as const).map((x) => (
          <label key={x} className="flex items-center gap-2">
            <input type="radio" name="protocol" value={x} checked={p === x} onChange={() => setP(x)} className="accent-indigo-600" />
            {x === "saml" ? "SAML 2.0" : "OpenID Connect"}
          </label>
        ))}
      </div>
      {p === "saml" ? (
        <>
          <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <p className="font-medium text-slate-700">In your identity provider</p>
            <div><span className="label">ACS (reply) URL</span><CopyField label="ACS URL" value={redirectUri} /></div>
            <div>
              <span className="label">Audience / SP entity ID</span>
              {sp ? <CopyField label="Entity ID" value={sp.entityId} /> : <p>Shown after you save once.</p>}
            </div>
            <p>Send the user&apos;s email address as the NameID (format: email address).</p>
          </div>
          <div>
            <label className="label" htmlFor="idpEntityId">IdP entity ID (issuer)</label>
            <input id="idpEntityId" name="idpEntityId" className="input" defaultValue={saml?.idpEntityId ?? ""} placeholder="http://www.okta.com/exk..." required />
          </div>
          <div>
            <label className="label" htmlFor="ssoUrl">IdP sign-in URL (SSO URL)</label>
            <input id="ssoUrl" name="ssoUrl" className="input" defaultValue={saml?.ssoUrl ?? ""} placeholder="https://yourcompany.okta.com/app/.../sso/saml" required />
          </div>
          <div>
            <label className="label" htmlFor="certificate">Signing certificate (PEM)</label>
            <textarea id="certificate" name="certificate" rows={5} spellCheck={false} className="input font-mono text-xs" defaultValue={saml?.certificate ?? ""} placeholder={"-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"} required />
          </div>
        </>
      ) : (
        <>
          <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <p className="font-medium text-slate-700">In your identity provider</p>
            <div><span className="label">Sign-in redirect URI</span><CopyField label="Redirect URI" value={redirectUri} /></div>
            <p>Create a web app using the authorization code flow, with the openid and email scopes.</p>
          </div>
          <div>
            <label className="label" htmlFor="issuer">Issuer URL</label>
            <input id="issuer" name="issuer" className="input" defaultValue={oidc?.issuer ?? ""} placeholder="https://login.microsoftonline.com/<tenant>/v2.0" required />
          </div>
          <div>
            <label className="label" htmlFor="clientId">Client ID</label>
            <input id="clientId" name="clientId" className="input" defaultValue={oidc?.clientId ?? ""} required />
          </div>
          <div>
            <label className="label" htmlFor="clientSecret">Client secret</label>
            <input id="clientSecret" name="clientSecret" type="password" autoComplete="off" className="input" placeholder={oidc?.hasSecret ? "Saved. Leave empty to keep it." : ""} required={!oidc?.hasSecret} />
            <p className="hint">Kept by Google Identity Platform only, never shown again.</p>
          </div>
        </>
      )}
    </>
  );
}
