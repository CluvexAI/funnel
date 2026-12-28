// Automatic checks: the position, backlink and AI-answer checks of a project, run on a timetable the owner chose. Off by default. Each check goes through the same
// charged-and-refunded path as the manual button (credits, quota, throttle-free because the clock paces it), is counted against the project's monthly credit cap, and
// when the cap or the credits run out the checks PAUSE with a plain reason instead of overspending. Called from the cron tick, once per workspace.

import { metered } from "@/lib/credits/meter";
import { priceOf } from "@/lib/credits/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { planAiRun, runAiRun } from "./ai-visibility";
import { refreshBacklinks } from "./backlinks";
import { cleanAuto, listProjects, noteAuto, trackAuto, type AutoChecks, type Every, type Project } from "./projects";
import { providerConfigured } from "./providers/dataforseo";
import { planRankCheck, runRankCheck } from "./rank-check";
import { freshAccessToken } from "@/lib/google/access";
import { isRealOAuth } from "@/lib/google/config";
import { getRecord, type GoogleTokenRecord } from "@/lib/google/store";
import { GscError, hasGscScope, syncSearchConsole } from "./gsc";

type Kind = "ranks" | "backlinks" | "ai";
export const MAX_CHECKS_PER_TICK = 3;
const DAY = 86_400_000;
export const EVERY_MS: Record<Exclude<Every, "off">, number> = { daily: DAY - 3_600_000, weekly: 7 * DAY, monthly: 30 * DAY };
const TOOL: Record<Kind, string> = { ranks: "seo-geo-rank", backlinks: "seo-geo-backlinks", ai: "seo-geo-ai-run" };
const LABEL: Record<Kind, string> = { ranks: "position check", backlinks: "backlink check", ai: "AI answer check" };

/** Which checks of a project are due: switched on, and either never run or last run longer ago than the interval. Exported for tests. */
export function dueChecks(a: AutoChecks, now: number): Kind[] {
  return (["ranks", "ai", "backlinks"] as Kind[]).filter((k) => {
    const every = a[k];
    if (every === "off") return false;
    const last = a.last[k];
    return last === undefined || now - last >= EVERY_MS[every];
  });
}

// One set for the whole process: the scheduler and the cron route are bundled apart, and both must see which check is already running.
const RUN_KEY = Symbol.for("cluvex.seoAutoRunning");
const running: Set<string> = ((globalThis as unknown as Record<symbol, Set<string> | undefined>)[RUN_KEY] ??= new Set<string>());

export interface AutoReport { ran: number; paused: number; failed: number; skipped: number }

/** What the Search Console timetable needs from outside, so a test can stand in for Google. */
export interface GscDeps {
  enabled?: () => boolean;
  record?: (userId: string) => GoogleTokenRecord | null;
  token?: (r: GoogleTokenRecord) => Promise<string | null>;
  sync?: typeof syncSearchConsole;
}

/** True when a Search Console reading is due: switched on, linked to a Google user's grant, and never read or read longer ago than the interval. */
export function gscDue(project: Project, now: number): boolean {
  const a = cleanAuto(project.auto);
  if (a.gsc === "off") return false;
  const last = a.last.gsc;
  return last === undefined || now - last >= EVERY_MS[a.gsc];
}

/**
 * Search Console readings on a timetable. It reads with the Google grant of whoever last connected the project (kept on the project), so it works with no one signed in.
 * Google's API is free, so no credits are used. A project that was never read by hand has no grant to use and says so. A dead grant is explained in the note and not retried until the next interval.
 */
export async function runGscAuto(now = Date.now(), projects: Project[] = listProjects(), deps: GscDeps = {}): Promise<AutoReport> {
  const rep: AutoReport = { ran: 0, paused: 0, failed: 0, skipped: 0 };
  if (!(deps.enabled ?? isRealOAuth)()) return rep;
  const record = deps.record ?? getRecord, token = deps.token ?? freshAccessToken, sync = deps.sync ?? syncSearchConsole;
  for (const project of projects) {
    if (!gscDue(project, now)) continue;
    const key = `gsc:${project.id}`;
    if (running.has(key)) { rep.skipped++; continue; }
    running.add(key);
    try {
      const userId = project.gsc?.userId;
      if (!userId) { trackAuto(project.id, "gsc", now, 0, "Search Console has not been read yet. Press the Search Console button once while signed in, then the timetable can carry on."); rep.skipped++; continue; }
      const grant = record(userId);
      if (!grant || !hasGscScope(grant.scopes)) { trackAuto(project.id, "gsc", now, 0, "Search Console is not connected: sign in with Google again and allow Search Console."); rep.paused++; continue; }
      const t = await token(grant);
      if (!t) { trackAuto(project.id, "gsc", now, 0, "The Google connection has expired. Sign in with Google again."); rep.paused++; continue; }
      await sync(project.id, t, grant.scopes, { now, userId });
      trackAuto(project.id, "gsc", now, 0, ""); rep.ran++;
    } catch (e) {
      trackAuto(project.id, "gsc", now, 0, `The last Search Console reading did not work: ${(e instanceof GscError ? e.message : "Google could not be reached").slice(0, 140)}`);
      rep.failed++;
    } finally { running.delete(key); }
  }
  return rep;
}

export async function runAutoChecks(now = Date.now(), env: NodeJS.ProcessEnv = process.env, projects: Project[] = listProjects(), fetcher?: typeof fetch, gscDeps?: GscDeps): Promise<AutoReport> {
  const call = { fetcher, env, now };
  // Search Console needs no data account and no credits, so it goes first and its counts are part of this report.
  const rep: AutoReport = await runGscAuto(now, projects, gscDeps);
  // Nothing is spent, and nothing is asked, without a data account.
  if (!providerConfigured(env)) return rep;
  const ws = currentWorkspace();
  const month = new Date(now).toISOString().slice(0, 7);
  let budget = MAX_CHECKS_PER_TICK;

  for (const project of projects) {
    const auto = cleanAuto(project.auto);
    for (const kind of dueChecks(auto, now)) {
      if (budget <= 0) { rep.skipped++; continue; }
      const key = `${ws}:${project.id}:${kind}`;
      if (running.has(key)) { rep.skipped++; continue; }

      // What this check would cost, in credits, before anything is asked.
      let units = 1, run: () => Promise<unknown>;
      if (kind === "ranks") {
        const plan = planRankCheck(project.id, {}, env);
        if (!plan.ok) { rep.skipped++; continue; } // no keywords logged yet
        units = plan.plan.keywords.length; run = () => runRankCheck(plan.plan, call);
      } else if (kind === "ai") {
        const plan = planAiRun(project.host, {}, env);
        if (!plan.ok) { rep.skipped++; continue; } // no questions tracked yet
        units = plan.plan.jobs.length; run = () => runAiRun(plan.plan, call);
      } else {
        run = () => refreshBacklinks(project.id, call);
      }
      const credits = priceOf(TOOL[kind]) * units;
      const spent = auto.spent.month === month ? auto.spent.credits : 0;
      if (spent + credits > auto.monthlyCap) {
        noteAuto(project.id, `Paused for this month: the ${LABEL[kind]} would go over the limit of ${auto.monthlyCap} credits (${spent} used). Raise the limit or wait for next month.`);
        rep.paused++; continue;
      }

      running.add(key); budget--;
      try {
        const out = await metered(ws, TOOL[kind], run, { units, now });
        if (out.ok) { trackAuto(project.id, kind, now, credits, ""); rep.ran++; auto.spent = { month, credits: spent + credits }; }
        else {
          // No credits or over a plan limit: pause with the reason, and do not try this project again until something changes.
          noteAuto(project.id, `Paused: ${out.error}`); rep.paused++;
          break;
        }
      } catch (e) {
        // A failed check was refunded. Wait for the next interval rather than asking again at once.
        trackAuto(project.id, kind, now, 0, `The last ${LABEL[kind]} did not work: ${e instanceof Error ? e.message.slice(0, 140) : "unknown problem"}`);
        rep.failed++;
      } finally { running.delete(key); }
    }
  }
  return rep;
}
