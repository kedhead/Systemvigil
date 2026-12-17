import { INVITABLE_ROLES, ROLES, ROLE_HELP, ROLE_LABELS, formatLimit } from "@systemvigil/core";
import { getEntitlements, listMembers, listOpenInvites } from "@systemvigil/db";
import { requireSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { ActionForm, ConfirmButton, SubmitButton } from "@/components/action-form";
import { PlanNote } from "@/components/plan-note";
import { timeAgo } from "@/components/status";
import { cancelInvite, invite, remove, resendInvite, setRole } from "./actions";

export const metadata = { title: "Members" };

export default async function Page() {
  const s = await requireSession();
  const [members, invites, plan] = await Promise.all([listMembers(s.orgId), listOpenInvites(s.orgId), getEntitlements(s.orgId)]);
  const editor = s.role !== "member";
  const seats = members.length + invites.length;
  const max = plan.limits.members;
  const full = seats >= max;
  const owners = members.filter((m) => m.role === "owner").length;
  const roleChoices = s.role === "owner" ? ROLES : INVITABLE_ROLES;

  return (
    <>
      <PageHeader title="Members" description="People who can sign in to this dashboard. To route alerts to groups of people, use Teams." />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <section className="card divide-y divide-slate-100">
            {members.map((m) => {
              const self = m.uid === s.uid;
              const canEdit = editor && !self && (s.role === "owner" || m.role !== "owner");
              return (
                <div key={m.uid} className="flex flex-wrap items-center gap-3 p-4">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{m.email}{self && <span className="ml-2 text-xs font-normal text-slate-500">you</span>}</div>
                    <div className="text-xs text-slate-500">Joined {timeAgo(m.createdAt)}</div>
                  </div>
                  {canEdit ? (
                    <ActionForm action={setRole} className="flex items-center gap-2">
                      <input type="hidden" name="uid" value={m.uid} />
                      <select name="role" defaultValue={m.role} className="input w-28 py-1 text-sm" aria-label={`Role for ${m.email}`}>
                        {roleChoices.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                      </select>
                      <SubmitButton className="btn-secondary px-2 py-1 text-xs">Save</SubmitButton>
                    </ActionForm>
                  ) : (
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">{ROLE_LABELS[m.role]}</span>
                  )}
                  {(canEdit || (self && !(m.role === "owner" && owners <= 1))) && (
                    <ActionForm action={remove}>
                      <input type="hidden" name="uid" value={m.uid} />
                      <ConfirmButton className="btn-secondary px-2 py-1 text-xs text-rose-700" message={self ? "Leave this organization? You'll lose access to the dashboard." : `Remove ${m.email}? They lose access right away and come off any teams.`}>
                        {self ? "Leave" : "Remove"}
                      </ConfirmButton>
                    </ActionForm>
                  )}
                </div>
              );
            })}
          </section>

          {invites.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold">Pending invitations</h2>
              <div className="card divide-y divide-slate-100">
                {invites.map((i) => (
                  <div key={i.id} className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{i.email}</div>
                      <div className="text-xs text-slate-500">{ROLE_LABELS[i.role]} · invited by {i.invitedByEmail} {timeAgo(i.createdAt)} · expires {new Date(i.expiresAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</div>
                    </div>
                    {editor && (
                      <>
                        <form action={resendInvite}>
                          <input type="hidden" name="email" value={i.email} />
                          <input type="hidden" name="role" value={i.role} />
                          <button className="btn-secondary px-2 py-1 text-xs">Resend</button>
                        </form>
                        <form action={cancelInvite}>
                          <input type="hidden" name="id" value={i.id} />
                          <button className="btn-secondary px-2 py-1 text-xs text-rose-700">Cancel</button>
                        </form>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        <aside className="space-y-4">
          {editor && (
            <section className="card p-5">
              <h2 className="font-semibold">Invite someone</h2>
              <p className="mb-3 text-xs text-slate-500">{seats} of {formatLimit(max)} seats used on {plan.name} (pending invitations count)</p>
              {full ? (
                <PlanNote>You&apos;ve used all {formatLimit(max)} seats on your {plan.name} plan.</PlanNote>
              ) : (
                <ActionForm action={invite} className="space-y-3" resetOnSuccess>
                  <input name="email" type="email" required className="input" placeholder="name@company.com" aria-label="Email" />
                  <select name="role" defaultValue="member" className="input" aria-label="Role">
                    {INVITABLE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
                  </select>
                  <SubmitButton className="btn-primary w-full" pendingText="Sending…">Send invitation</SubmitButton>
                </ActionForm>
              )}
            </section>
          )}
          <section className="card p-5 text-sm">
            <h2 className="mb-2 font-semibold">Roles</h2>
            <dl className="space-y-2">
              {ROLES.map((r) => (
                <div key={r}><dt className="font-medium">{ROLE_LABELS[r]}</dt><dd className="text-slate-500">{ROLE_HELP[r]}</dd></div>
              ))}
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}
