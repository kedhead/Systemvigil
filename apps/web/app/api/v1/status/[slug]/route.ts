import { NextResponse } from "next/server";
import { STATUS_LABELS, aggregateUptime } from "@systemvigil/core";
import { getSummaryBySlug } from "@systemvigil/db";

/** Public read-only status API. Cached at the CDN for 15s. */
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const res = await getSummaryBySlug(slug.toLowerCase());
  if (!res) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const s = res.summary;
  const body = {
    page: { name: s.page.name, slug: s.page.slug, url: s.page.homepageUrl ?? null },
    status: { indicator: s.overall, description: STATUS_LABELS[s.overall] },
    components: s.components.map((c) => ({
      id: c.id,
      name: c.name,
      group: s.groups.find((g) => g.id === c.groupId)?.name ?? null,
      status: c.status,
      uptime90d: aggregateUptime(c.uptime),
    })),
    incidents: s.activeIncidents.map((i) => ({
      id: i.id, title: i.title, status: i.status, impact: i.impact, componentIds: i.componentIds,
      createdAt: new Date(i.createdAt).toISOString(), updatedAt: new Date(i.updatedAt).toISOString(),
      updates: i.updates.map((u) => ({ status: u.status, message: u.message, createdAt: new Date(u.createdAt).toISOString() })),
    })),
    maintenances: [...s.activeMaintenances, ...s.upcomingMaintenances].map((m) => ({
      id: m.id, title: m.title, status: m.status, componentIds: m.componentIds,
      scheduledStart: new Date(m.scheduledStart).toISOString(), scheduledEnd: new Date(m.scheduledEnd).toISOString(),
    })),
    updatedAt: new Date(s.updatedAt).toISOString(),
  };
  return NextResponse.json(body, {
    headers: { "cache-control": "public, max-age=15, s-maxage=15, stale-while-revalidate=60", "access-control-allow-origin": "*" },
  });
}
