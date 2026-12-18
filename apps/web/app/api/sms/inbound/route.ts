import { NextResponse, type NextRequest } from "next/server";
import { handleInboundSms, verifyTwilioSignature } from "@systemvigil/db";

/**
 * Twilio posts replies to our number here. STOP-type words remove the number
 * from every page. Twilio itself sends the carrier-required STOP/HELP replies,
 * so we answer with an empty TwiML response.
 */
export async function POST(req: NextRequest) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const base = (process.env.APP_URL || "").replace(/\/$/, "");
  if (!token || !base) return NextResponse.json({ error: "not configured" }, { status: 404 });
  const form = await req.formData();
  const params: Record<string, string> = {};
  form.forEach((v, k) => {
    params[k] = String(v);
  });
  if (!verifyTwilioSignature(token, `${base}/api/sms/inbound`, params, req.headers.get("x-twilio-signature"))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 403 });
  }
  await handleInboundSms(params.From ?? "", params.Body ?? "");
  return new NextResponse("<Response/>", { headers: { "content-type": "text/xml" } });
}
