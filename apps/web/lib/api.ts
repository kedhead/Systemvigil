import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  API_RATE_LIMIT_PER_MINUTE,
  PlanLimitError,
  apiKeyFromHeaders,
  hasFeature,
  rangeAverage,
  rateLimit,
  type Metric,
  type ApiKey,
  type ApiScope,
} from "@systemvigil/core";
import { authenticateApiKey, getEntitlements, recordAudit, refs } from "@systemvigil/db";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly headers: Record<string, string> = {}) {
    super(message);
  }
}

export const notFound = (what: string) => new ApiError(404, "not_found", `${what} not found`);

// Approximate per-instance limit; App Hosting runs few instances, so this is enough to stop runaway scripts.
const hits = new Map<string, number[]>();

export interface ApiContext {
  key: ApiKey;
  orgId: string;
  pageId: string;
  /** Record an audit entry attributed to this key. */
  audit: (action: string, target?: { type: string; id?: string; name?: string } | null, details?: Record<string, string | number | boolean | null> | null) => Promise<void>;
}

/** Wrap a /api/v1 handler: key auth, scope, plan, rate limit and JSON errors. */
export async function handleApi(req: Request, scope: ApiScope, fn: (ctx: ApiContext) => Promise<unknown>, okStatus = 200): Promise<Response> {
  try {
    const raw = apiKeyFromHeaders(req.headers);
    if (!raw) throw new ApiError(401, "unauthorized", "Send your API key as \"Authorization: Bearer sv_…\"");
    const key = await authenticateApiKey(raw);
    if (!key) throw new ApiError(401, "unauthorized", "This API key is invalid or has been revoked");
    if (scope === "write" && key.scope !== "write") throw new ApiError(403, "forbidden", "This key is read only");

    const rl = rateLimit(hits.get(key.id) ?? [], Date.now(), API_RATE_LIMIT_PER_MINUTE);
    hits.set(key.id, rl.hits);
    if (!rl.ok) throw new ApiError(429, "rate_limited", `Slow down: up to ${API_RATE_LIMIT_PER_MINUTE} requests a minute per key`, { "retry-after": String(rl.retryAfter) });

    if (!hasFeature(await getEntitlements(key.orgId), "developerApi")) throw new ApiError(403, "plan_required", "Your plan doesn't include the API");
    const ctx: ApiContext = {
      key, orgId: key.orgId, pageId: key.pageId,
      audit: (action, target, details) =>
        recordAudit(key.orgId, { actorUid: null, actorEmail: `API key "${key.name}"`, via: "api", action, target: target ?? null, details: details ?? null }),
    };
    const data = await fn(ctx);
    return NextResponse.json({ data }, { status: okStatus, headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof ApiError) return error(e.status, e.code, e.message, undefined, e.headers);
    if (e instanceof z.ZodError) return error(422, "invalid_request", "Some fields are missing or invalid", e.issues.map((i) => ({ field: i.path.join("."), message: i.message })));
    if (e instanceof PlanLimitError) return error(403, "plan_limit", e.message);
    console.error("[api]", e);
    return error(500, "server_error", "Something went wrong on our side");
  }
}

function error(status: number, code: string, message: string, details?: unknown, headers: Record<string, string> = {}) {
  return NextResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status, headers: { "cache-control": "no-store", ...headers } });
}

export async function jsonBody(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new ApiError(400, "invalid_json", "The request body must be JSON");
  }
}

/** Every id must be a location on this page. */
export async function assertLocations(orgId: string, pageId: string, ids: string[]) {
  if (!ids.length) return;
  const snaps = await Promise.all([...new Set(ids)].map((id) => refs.locations(orgId, pageId).doc(id).get()));
  const missing = snaps.filter((s) => !s.exists).map((s) => s.id);
  if (missing.length) throw new ApiError(422, "invalid_request", `Unknown location ids: ${missing.join(", ")}`);
}

/** Every id must be a component on this page. */
export async function assertComponents(orgId: string, pageId: string, ids: string[]) {
  if (!ids.length) return;
  const snaps = await Promise.all([...new Set(ids)].map((id) => refs.components(orgId, pageId).doc(id).get()));
  const missing = snaps.filter((s) => !s.exists).map((s) => s.id);
  if (missing.length) throw new ApiError(422, "invalid_request", `Unknown component ids: ${missing.join(", ")}`);
}

export function metricToApi(m: Metric, now = Date.now()) {
  return {
    id: m.id,
    name: m.name,
    unit: m.suffix || null,
    decimals: m.decimals,
    source: m.source.type === "api" ? "api" : "uptime_check",
    visible: m.visible,
    latest: m.lastAt ? { value: m.lastValue, at: new Date(m.lastAt).toISOString() } : null,
    average: { day: rangeAverage(m.series, "day", now), week: rangeAverage(m.series, "week", now), month: rangeAverage(m.series, "month", now) },
  };
}
