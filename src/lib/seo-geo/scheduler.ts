// The SEO, AEO & GEO clock for one server. Two timers, both in this process, so nothing outside has to call /api/cron/tick for the automatic checks to happen:
//   • every minute: the checks each project owner switched on (positions, AI answers, backlinks, Search Console), for every workspace that is not paused or blocked;
//   • every few seconds while a site crawl is running: the next few pages of it, so a crawl goes on whether or not anyone has the page open.
// It runs only the SEO work, never the platform's billing or publishing jobs, which stay with the cron tick. Safe next to the tick: a check already running is left alone
// (the sets are shared by the whole process) and each check records when it ran. Turn off with SEO_SCHEDULER=0. Server only.

import { heldKind } from "@/lib/admin/access";
import { allWorkspaces, runInWorkspace } from "@/lib/workspace-context";
import { runAutoChecks } from "./auto-checks";
import { crawlWorkspaces, hasRunningCrawl, runCrawlTick } from "./crawl";

const KEY = Symbol.for("cluvex.seoScheduler");
type Slot = { checks?: ReturnType<typeof setInterval>; crawl?: ReturnType<typeof setInterval>; checking: boolean; pumping: boolean };
const slot = (): Slot => { const g = globalThis as unknown as Record<symbol, Slot | undefined>; return (g[KEY] ??= { checking: false, pumping: false }); };

export const CHECKS_EVERY_MS = 60_000;
export const CRAWL_EVERY_MS = 3_000;

/** One minute's work: the due automatic checks of every workspace, and any crawl in progress. Exported so a test (or a manual tick) can run it once. */
export async function runSeoMinute(now = Date.now()): Promise<{ workspaces: number }> {
  let n = 0;
  for (const ws of allWorkspaces()) {
    if (heldKind(ws)) continue;
    n++;
    await runInWorkspace(ws, async () => {
      await runAutoChecks(now);
      // A crawl left running when the server stopped is picked up here and then handed to the fast pump.
      if (hasRunningCrawl()) { crawlWorkspaces().add(ws); await runCrawlTick(now); }
    });
  }
  return { workspaces: n };
}

/** A few seconds' work: the next pages of every crawl in progress. A workspace with none left drops out of the list. */
export async function pumpCrawls(now = Date.now()): Promise<{ stepped: number }> {
  let stepped = 0;
  for (const ws of [...crawlWorkspaces()]) {
    if (heldKind(ws)) continue;
    await runInWorkspace(ws, async () => {
      if (!hasRunningCrawl()) { crawlWorkspaces().delete(ws); return; }
      stepped += (await runCrawlTick(now)).stepped;
    });
  }
  return { stepped };
}

export function startSeoScheduler(): void {
  if (process.env.SEO_SCHEDULER === "0" || process.env.VITEST || process.env.NODE_ENV === "test") return;
  const s = slot();
  if (s.checks) return;
  s.checks = setInterval(() => {
    if (s.checking) return;
    s.checking = true;
    void runSeoMinute().catch(() => undefined).finally(() => { s.checking = false; });
  }, CHECKS_EVERY_MS);
  s.crawl = setInterval(() => {
    if (s.pumping || crawlWorkspaces().size === 0) return;
    s.pumping = true;
    void pumpCrawls().catch(() => undefined).finally(() => { s.pumping = false; });
  }, CRAWL_EVERY_MS);
  s.checks.unref?.(); s.crawl.unref?.();
}
