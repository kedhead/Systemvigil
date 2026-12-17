import { NextResponse, type NextRequest } from "next/server";
import { handleStripeWebhook } from "@systemvigil/db";

/** Stripe calls this when a subscription changes. The signature is checked before anything is read. */
export async function POST(req: NextRequest) {
  const body = await req.text();
  try {
    const res = await handleStripeWebhook(body, req.headers.get("stripe-signature"));
    return NextResponse.json({ received: true, ...res });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "error";
    const bad = /signature|not configured/i.test(msg);
    if (!bad) console.error("[stripe] webhook failed", e);
    // 400 = don't retry (bad request); 500 = Stripe retries later.
    return NextResponse.json({ error: bad ? "invalid" : "failed" }, { status: bad ? 400 : 500 });
  }
}
