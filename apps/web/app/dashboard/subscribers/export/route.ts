import { NextResponse } from "next/server";
import { hasFeature } from "@systemvigil/core";
import { exportSubscribersCsv, getEntitlements, recordAudit } from "@systemvigil/db";
import { requireSession } from "@/lib/session";

/** Every subscriber on every page, with consent evidence (owners and admins on plans with compliance tools). */
export async function GET() {
  const s = await requireSession();
  if (s.role === "member" || !hasFeature(await getEntitlements(s.orgId), "complianceTools")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { csv, count } = await exportSubscribersCsv(s.orgId);
  await recordAudit(s.orgId, { actorUid: s.uid, actorEmail: s.email, via: "dashboard", action: "subscriber.exported", details: { rows: count } });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="subscribers-${day}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
