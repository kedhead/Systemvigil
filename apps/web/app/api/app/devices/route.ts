import type { NextRequest } from "next/server";
import { deviceInputSchema } from "@systemvigil/core";
import { listDevices, registerDevice } from "@systemvigil/db";
import { body, withApp } from "@/lib/app-auth";

export async function GET(req: NextRequest) {
  return withApp(req, async (s) => ({ devices: (await listDevices(s.uid)).map(({ token: _t, ...d }) => d) }));
}

/** Register or refresh this phone's push token. Called on every app start. */
export async function PUT(req: NextRequest) {
  return withApp(req, async (s) => {
    const input = deviceInputSchema.parse(await body(req));
    await registerDevice(s.uid, input);
    return { ok: true };
  });
}
