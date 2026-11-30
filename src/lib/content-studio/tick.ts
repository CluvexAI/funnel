// Content Studio background work, shared by the UI ticker (/api/content-studio/[portalId]/run-jobs) and the
// platform cron (/api/cron/content-studio), so scheduled posts go out even when nobody has the app open.

import { syncMetrics, weeklyLearnings } from "./analytics";
import { researchDue, runResearch } from "./research";
import { renewInstagramToken } from "./connections";
import { reconcile, runDueJobs, type TickResult } from "./scheduler";
import { getCsDb } from "./store";

export interface PortalHousekeeping {
  portalId: string;
  metricsSynced: number;
  learnings: number;
  autoResearch: boolean;
  error?: string;
}

/** Per-portal weekly loop: metrics, learnings written back, and auto-research when due and autonomy allows. */
export async function portalHousekeeping(portalId: string, now: number): Promise<PortalHousekeeping> {
  for (const c of getCsDb().connections.filter((x) => x.portalId === portalId && x.platform === "instagram")) await renewInstagramToken(c, now);
  const metricsSynced = await syncMetrics(portalId, now);
  const learnings = weeklyLearnings(portalId, now).length;
  let autoResearch = false;
  const db = getCsDb();
  if (researchDue(db, portalId, now)) {
    const settings = db.settings.find((s) => s.portalId === portalId);
    // Unattended drafts only when autonomy allows; they are still gated by approval downstream.
    if (settings && settings.autonomyLevel !== "draft_only") {
      await runResearch(portalId, { now });
      autoResearch = true;
    }
  }
  return { portalId, metricsSynced, learnings, autoResearch };
}

export interface CronTickResult {
  jobs: TickResult;
  reconciled: number;
  portals: PortalHousekeeping[];
}

/** One platform-cron pass over every portal: due publish jobs, reconciler, then each portal's housekeeping. */
export async function runContentStudioTick(now: number = Date.now()): Promise<CronTickResult> {
  const jobs = await runDueJobs(now);
  const reconciled = reconcile(now);
  const portals: PortalHousekeeping[] = [];
  for (const portalId of [...new Set(getCsDb().settings.map((s) => s.portalId))]) {
    try {
      portals.push(await portalHousekeeping(portalId, now));
    } catch (e) {
      // One portal failing must not stop the others.
      portals.push({ portalId, metricsSynced: 0, learnings: 0, autoResearch: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { jobs, reconciled, portals };
}
