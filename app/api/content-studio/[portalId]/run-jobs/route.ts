// Content Studio — scheduler tick (plan §10 "A reconciler runs every minute"). Runs the
// due publish jobs, the reconciler and the analytics sync. Called by the Content Studio
// UI ticker while open and safe to call from an external cron for always-on scheduling.

import { connection } from "next/server";
import { type NextRequest } from "next/server";
import { jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import { runDueJobs, reconcile } from "@/lib/content-studio/scheduler";
import { syncMetrics, weeklyLearnings } from "@/lib/content-studio/analytics";
import { researchDue, runResearch } from "@/lib/content-studio/research";
import { getCsDb } from "@/lib/content-studio/store";
import { guardCs } from "@/lib/content-studio/guard";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "publish.manage");
  if (!guard.ok) return guard.response;
  const now = Date.now();

  const jobs = await runDueJobs(now);
  const reconciled = reconcile(now);
  const metricsSynced = await syncMetrics(portalId, now);

  // Weekly loop: learnings written back, and auto-research when cadence is due and the
  // autonomy level allows unattended drafts (still gated by approval downstream).
  const learnings = weeklyLearnings(portalId, now);
  let autoResearch = false;
  const db = getCsDb();
  if (researchDue(db, portalId, now)) {
    const settings = db.settings.find((s) => s.portalId === portalId);
    if (settings && settings.autonomyLevel !== "draft_only") {
      await runResearch(portalId, { now });
      autoResearch = true;
    }
  }

  return jsonOk({ jobs, reconciled, metricsSynced, learnings: learnings.length, autoResearch });
}
