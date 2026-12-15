import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { runRollups, tick } from "./tick";

/**
 * Cloud Run worker.
 *   POST /tick    every minute (Cloud Scheduler): due monitors + maintenance timers
 *   POST /rollup  every 5 minutes (Cloud Scheduler): uptime rollups + page summaries
 * Auth: `x-worker-secret: $WORKER_SECRET`, and the service is deployed with
 * --no-allow-unauthenticated so only the Scheduler service account (OIDC) can call it.
 *
 * `--loop` runs both on timers for local development.
 */

const secret = process.env.WORKER_SECRET ?? "";

function authorized(header: string | undefined) {
  if (!secret) return process.env.NODE_ENV !== "production";
  const want = Buffer.from(secret);
  const got = Buffer.from(header ?? "");
  return got.length === want.length && timingSafeEqual(got, want);
}

if (process.argv.includes("--loop")) {
  console.log("[worker] loop mode: tick every 20s, rollup every 60s");
  const run = async (name: string, fn: () => Promise<unknown>) => {
    try {
      console.log(`[worker] ${name}`, JSON.stringify(await fn()));
    } catch (e) {
      console.error(`[worker] ${name} failed`, e);
    }
  };
  let busy = false;
  const loop = async () => {
    if (busy) return;
    busy = true;
    await run("tick", () => tick());
    busy = false;
  };
  void loop();
  setInterval(loop, 20_000);
  setInterval(() => run("rollup", () => runRollups()), 60_000);
} else {
  const port = Number(process.env.PORT ?? 8081);
  createServer(async (req, res) => {
    const send = (code: number, body: unknown) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.url === "/healthz") return send(200, { ok: true });
    if (req.method !== "POST") return send(405, { error: "method not allowed" });
    if (!authorized(req.headers["x-worker-secret"] as string | undefined)) return send(401, { error: "unauthorized" });
    try {
      if (req.url === "/tick") return send(200, await tick());
      if (req.url === "/rollup") return send(200, await runRollups());
      return send(404, { error: "not found" });
    } catch (e) {
      console.error(e);
      return send(500, { error: e instanceof Error ? e.message : "error" });
    }
  }).listen(port, () => console.log(`[worker] listening on :${port}`));
}
