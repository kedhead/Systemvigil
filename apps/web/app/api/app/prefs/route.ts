import type { NextRequest } from "next/server";
import { z } from "zod";
import { setTeamMuted, setTeamPush } from "@systemvigil/db";
import { body, withApp } from "@/lib/app-auth";

const prefsSchema = z.object({
  teamPush: z.boolean().optional(),
  mute: z.object({ teamId: z.string().min(1), muted: z.boolean() }).optional(),
});

export async function PATCH(req: NextRequest) {
  return withApp(req, async (s) => {
    const p = prefsSchema.parse(await body(req));
    if (p.teamPush !== undefined) await setTeamPush(s.orgId, s.uid, p.teamPush);
    if (p.mute) await setTeamMuted(s.orgId, s.uid, p.mute.teamId, p.mute.muted);
    return { ok: true };
  });
}
