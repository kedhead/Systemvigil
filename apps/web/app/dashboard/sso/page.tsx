import { cheapestPlanWith, hasFeature, samlServiceProvider, ssoRecordName, ssoRecordValue, type Org } from "@systemvigil/core";
import { authDomain, getEntitlements, refs } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { CopyField } from "@/components/copy-field";
import { PlanNote } from "@/components/plan-note";
import { addDomain, checkDomains, dropDomain, saveProvider, saveState } from "./actions";
import { ProtocolFields } from "./protocol-fields";

export const metadata = { title: "Single sign-on" };

export default async function Page() {
  const s = await requireSession();
  const [plan, orgSnap] = await Promise.all([getEntitlements(s.orgId), refs.org(s.orgId).get()]);
  const sso = (orgSnap.data() as Org).sso ?? null;
  const owner = s.role === "owner";
  const allowed = hasFeature(plan, "sso");
  const host = authDomain();
  const sp = sso ? samlServiceProvider(host, sso.tenantId) : null;
  const verified = sso?.domains.filter((d) => d.verified) ?? [];

  return (
    <>
      <PageHeader title="Single sign-on" description="Let your team sign in with your company identity provider (Okta, Microsoft Entra ID, Google Workspace, OneLogin, JumpCloud, or any SAML 2.0 or OpenID Connect provider)." />
      {!allowed && !sso ? (
        <PlanNote>Single sign-on is part of the {cheapestPlanWith("sso").name} plan.</PlanNote>
      ) : !owner ? (
        <p className="card max-w-2xl p-6 text-sm text-slate-600">
          {sso?.enabled ? `Single sign-on is on${sso.enforce ? " and required" : ""}. ` : "Single sign-on isn't switched on. "}Only owners can change it.
        </p>
      ) : (
        <div className="max-w-2xl space-y-8">
          <section className="card space-y-4 p-6">
            <div>
              <h2 className="font-semibold">1. Identity provider</h2>
              <p className="text-sm text-slate-500">Create an app for System Vigil in your identity provider, then paste its details here.</p>
            </div>
            <ActionForm action={saveProvider} className="space-y-4">
              <ProtocolFields
                initial={sso?.protocol ?? "saml"}
                saml={sso?.saml ? { idpEntityId: sso.saml.idpEntityId, ssoUrl: sso.saml.ssoUrl, certificate: sso.saml.certificates.join("\n") } : null}
                oidc={sso?.oidc ? { issuer: sso.oidc.issuer, clientId: sso.oidc.clientId, hasSecret: sso.oidc.hasSecret } : null}
                sp={sp}
                redirectUri={`https://${host}/__/auth/handler`}
              />
              <SubmitButton>Save identity provider</SubmitButton>
            </ActionForm>
          </section>

          <section className="card space-y-4 p-6">
            <div>
              <h2 className="font-semibold">2. Email domains</h2>
              <p className="text-sm text-slate-500">People with addresses on these domains sign in through your provider and join as members on first sign-in. Prove each domain is yours with a DNS record.</p>
            </div>
            {!sso ? (
              <p className="text-sm text-slate-500">Save your identity provider first.</p>
            ) : (
              <>
                {sso.domains.length > 0 && (
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                    {sso.domains.map((d) => (
                      <li key={d.domain} className="space-y-2 p-3">
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono text-sm">{d.domain}</span>
                          <div className="flex items-center gap-3">
                            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${d.verified ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"}`}>{d.verified ? "Verified" : "Waiting for DNS"}</span>
                            <form action={dropDomain}>
                              <input type="hidden" name="domain" value={d.domain} />
                              <ConfirmButton className="text-xs text-slate-400 hover:text-rose-600" message={`Remove ${d.domain}? People there won't be able to sign in with SSO.`}>Remove</ConfirmButton>
                            </form>
                          </div>
                        </div>
                        {!d.verified && (
                          <div className="space-y-1 text-xs text-slate-600">
                            <p>Add this TXT record at your DNS provider:</p>
                            <CopyField label="Record name" value={ssoRecordName(d.domain)} />
                            <CopyField label="Record value" value={ssoRecordValue(d.token)} />
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2">
                  <ActionForm action={addDomain} className="flex flex-1 flex-wrap gap-2" resetOnSuccess>
                    <input name="domain" className="input max-w-xs" placeholder="yourcompany.com" aria-label="Email domain" required />
                    <SubmitButton>Add domain</SubmitButton>
                  </ActionForm>
                  {sso.domains.some((d) => !d.verified) && (
                    <ActionForm action={checkDomains}>
                      <SubmitButton className="btn-secondary" pendingText="Checking…">Check DNS</SubmitButton>
                    </ActionForm>
                  )}
                </div>
              </>
            )}
          </section>

          <section className="card space-y-4 p-6">
            <div>
              <h2 className="font-semibold">3. Switch it on</h2>
              <p className="text-sm text-slate-500">Test with one person first: once it&apos;s on, anyone on {verified.length ? verified.map((d) => d.domain).join(", ") : "your verified domains"} can use &ldquo;Sign in with SSO&rdquo; on the sign-in page.</p>
            </div>
            <ActionForm action={saveState} className="space-y-3">
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" name="enabled" defaultChecked={!!sso?.enabled} disabled={!sso || !verified.length} className="mt-1 accent-indigo-600" />
                <span><span className="font-medium">Allow sign-in with SSO</span> <span className="text-slate-500">New people join as Members; change roles on the Members page.</span></span>
              </label>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" name="enforce" defaultChecked={!!sso?.enforce} disabled={!sso || !verified.length} className="mt-1 accent-indigo-600" />
                <span><span className="font-medium">Require SSO</span> <span className="text-slate-500">Admins and members on your domains can no longer use a password or Google. Owners still can, so you can&apos;t lock yourself out.</span></span>
              </label>
              <p className="hint">Private status pages also offer &ldquo;Sign in with company SSO&rdquo;, and everyone on your verified domains can view them.</p>
              <SubmitButton>Save</SubmitButton>
            </ActionForm>
          </section>
        </div>
      )}
    </>
  );
}
