import { NextResponse, type NextRequest } from "next/server";
import { getUserContext, saveAttachment } from "@systemvigil/db";
import { getAuthUser } from "@/lib/session";

/** Upload one file for an incident or maintenance post. Owners and admins only. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) {
    return NextResponse.json({ error: "Bad origin" }, { status: 403 });
  }
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in again" }, { status: 401 });
  const ctx = await getUserContext(user.uid);
  if (!ctx || ctx.role === "member") return NextResponse.json({ error: "You don't have permission to do that" }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file" }, { status: 400 });
  try {
    const a = await saveAttachment(ctx.orgId, user.uid, { name: file.name, contentType: file.type, bytes: Buffer.from(await file.arrayBuffer()) });
    return NextResponse.json(a);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Upload failed" }, { status: 400 });
  }
}
