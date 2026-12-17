import type { NextRequest } from "next/server";
import { entitlementsFor, planAllowsPush, type Member, type Org, type Page } from "@systemvigil/core";
import { refs, withId } from "@systemvigil/db";
import { withApp } from "@/lib/app-auth";

/** Who am I, which org and page, and my push settings. The app reads live data from Firestore directly. */
export async function GET(req: NextRequest) {
  return withApp(req, async (s) => {
    const [org, page, member] = await Promise.all([
      refs.org(s.orgId).get(),
      refs.page(s.orgId, s.pageId).get(),
      refs.members(s.orgId).doc(s.uid).get(),
    ]);
    const o = withId<Org>(org);
    const p = withId<Page>(page);
    const m = member.data() as Member;
    return {
      uid: s.uid,
      email: s.email,
      role: s.role,
      org: { id: o.id, name: o.name, plan: o.plan, push: planAllowsPush(o), planName: entitlementsFor(o).name },
      page: { id: p.id, name: p.name, slug: p.slug, brandColor: p.branding.brandColor, logoUrl: p.branding.logoUrl ?? null },
      prefs: { teamPush: m.teamPush !== false, mutedTeamIds: m.mutedTeamIds ?? [] },
    };
  });
}
