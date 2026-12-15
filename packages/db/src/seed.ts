/**
 * Seed the local emulators with a demo account and 90 days of history.
 *   pnpm emulators   (in another terminal)
 *   pnpm seed
 * Sign in as demo@systemvigil.test / demo1234, public page at /s/demo.
 */
import { addMinutes, dayKey, emptyDay, lastNDays, type UptimeDay } from "@systemvigil/core";
import { adminAuth } from "./admin";
import { createIncident, addIncidentUpdate } from "./incidents";
import { createOrgForUser } from "./orgs";
import { refs } from "./refs";
import { rebuildSummary } from "./summary";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
  console.error("Refusing to seed: FIRESTORE_EMULATOR_HOST is not set (emulators only).");
  process.exit(1);
}

const email = "demo@systemvigil.test";
const now = Date.now();

async function main() {
  const user = await adminAuth().createUser({ email, password: "demo1234" }).catch(() => adminAuth().getUserByEmail(email));
  const { orgId, pageId } = await createOrgForUser(user.uid, email, { orgName: "Demo Co", pageName: "Demo Co Status", slug: "demo" }).catch(async (e) => {
    console.log("Org exists already:", e.message);
    process.exit(0);
  });

  const group = await refs.groups(orgId, pageId).add({ name: "Core platform", order: 0 });
  const comps = await refs.components(orgId, pageId).orderBy("order").get();
  const extra = ["Checkout API", "Payments", "Notifications"];
  for (const [i, name] of extra.entries()) {
    await refs.components(orgId, pageId).add({ name, description: "", groupId: group.id, status: "operational", order: comps.size + i, recentUptime: {}, createdAt: now });
  }

  // 90 days of mostly-good uptime with a few bad days.
  const all = await refs.components(orgId, pageId).get();
  for (const doc of all.docs) {
    const recent: Record<string, UptimeDay> = {};
    for (const d of lastNDays(90, now)) {
      let day = emptyDay(d);
      const r = Math.random();
      if (r < 0.04) day = addMinutes(addMinutes(day, "major_outage", 20 + Math.floor(Math.random() * 90)), "operational", 1300);
      else if (r < 0.09) day = addMinutes(addMinutes(day, "partial_outage", 30 + Math.floor(Math.random() * 120)), "operational", 1300);
      else if (r < 0.12) day = addMinutes(addMinutes(day, "degraded", 60), "operational", 1380);
      else day = addMinutes(day, "operational", d === dayKey(now) ? Math.floor((now % 86_400_000) / 60_000) : 1440);
      recent[d] = day;
    }
    await doc.ref.update({ recentUptime: recent, lastRollupAt: now });
  }

  const api = all.docs.find((d) => d.data().name === "API")!.id;
  const past = await createIncident(orgId, pageId, {
    title: "API errors for some EU customers", message: "We're seeing elevated 5xx errors from the EU region.", status: "investigating",
    impact: "major", componentIds: [api], componentStatus: "partial_outage", notify: false,
  }, now - 6 * 86_400_000);
  await addIncidentUpdate(orgId, pageId, past, { status: "identified", message: "A bad config push to one load balancer. Rolling back.", notify: false }, now - 6 * 86_400_000 + 20 * 60_000);
  await addIncidentUpdate(orgId, pageId, past, { status: "resolved", message: "Rollback complete and error rates are back to normal.", notify: false }, now - 6 * 86_400_000 + 55 * 60_000);
  await rebuildSummary(orgId, pageId, now);
  console.log(`Seeded. Sign in as ${email} / demo1234 and open /s/demo`);
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
