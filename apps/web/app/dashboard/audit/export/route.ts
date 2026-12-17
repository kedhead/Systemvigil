import { NextResponse } from "next/server";
import { auditToCsv, hasFeature } from "@systemvigil/core";
import { getEntitlements, listAudit } from "@systemvigil/db";
import { requireSession } from "@/lib/session";

/** Last 10,000 audit entries as CSV (owners and admins on plans with the audit trail). */
export async function GET() {
  const s = await requireSession();
  if (s.role === "member" || !hasFeature(await getEntitlements(s.orgId), "auditTrail")) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const entries = await listAudit(s.orgId, { limit: 10_000 });
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(auditToCsv(entries), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="audit-trail-${day}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
