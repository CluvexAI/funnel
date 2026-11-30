// Content Studio — scheduler tick (plan §10 "A reconciler runs every minute"). Runs the
// due publish jobs, the reconciler and the analytics sync. Called by the Content Studio
// UI ticker while open and safe to call from an external cron for always-on scheduling.

import { connection } from "next/server";
import { type NextRequest } from "next/server";
import { jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import { runDueJobs, reconcile } from "@/lib/content-studio/scheduler";
import { portalHousekeeping } from "@/lib/content-studio/tick";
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
  // Weekly loop for this portal: metrics, learnings, and auto-research when due and autonomy allows.
  const { metricsSynced, learnings, autoResearch } = await portalHousekeeping(portalId, now);

  return jsonOk({ jobs, reconciled, metricsSynced, learnings, autoResearch });
}
