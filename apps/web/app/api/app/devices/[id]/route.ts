import type { NextRequest } from "next/server";
import { z } from "zod";
import { removeDevice, setDeviceEnabled } from "@systemvigil/db";
import { body, withApp } from "@/lib/app-auth";

type Ctx = { params: Promise<{ id: string }> };

/** Pause or resume push on one phone. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return withApp(req, async (s) => {
    const { enabled } = z.object({ enabled: z.boolean() }).parse(await body(req));
    await setDeviceEnabled(s.uid, (await params).id, enabled);
    return { ok: true };
  });
}

/** Sign-out: forget this phone. */
export async function DELETE(req: NextRequest, { params }: Ctx) {
  return withApp(req, async (s) => {
    await removeDevice(s.uid, (await params).id);
    return { ok: true };
  });
}
