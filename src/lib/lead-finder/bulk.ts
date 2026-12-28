// Large Lead Finder searches: 50 to 10,000 leads from the Google Maps engine. One Maps search gives about 120 businesses at most, so the same category is searched in
// each of the biggest cities of the area (see cities.ts), eight cities per engine job. The engine runs its jobs one after another, so a big search takes hours: it is
// started, saved (bulk-store.ts) and read again later. Credits are held at the start and only the leads delivered are kept (credits/meter.ts). Server side only.

import { randomBytes } from "node:crypto";
import { countUse, holdCredits, releaseHold, settleHold } from "@/lib/credits/meter";
import type { WorkspaceId } from "@/lib/workspace";
import { cityKeyword, loadCities, planCities, type City, type CityPlan } from "./cities";
import { engineCall, jobName, mapRows, type EngineConfig } from "./engine";
import type { GeoPoint } from "./radius";
import type { FoundBusiness } from "./search";
import { isBulkCount } from "./bulk-sizes";
import { getBulk, saveBulk, type BulkJob, type BulkSearch } from "./bulk-store";

export { BULK_COUNTS, estimateMinutes, isBulkCount } from "./bulk-sizes";

const CITIES_PER_JOB = 8;
const PAGES_PER_CITY = 6; // 6 x 20 = Google's cap of about 120 per search
const SECONDS_PER_CITY = 240;
/** Stop starting more cities once the jobs have found this many times what was asked: the rest are removed before they run. */
const ENOUGH = 1.25;
const TOOL = "lead-finder";


export interface BulkInput {
  query: string;
  cc: string;
  state?: string;
  /** Shown to the person: "Maharashtra, India". */
  where: string;
  pin?: GeoPoint | null;
  radiusKm?: number;
  target: number;
  withWebsites: boolean;
  workspace: WorkspaceId;
}

export type Started = { ok: true; search: BulkSearch } | { ok: false; status: number; code: string; error: string };

export async function planBulk(input: Pick<BulkInput, "cc" | "state" | "pin" | "radiusKm" | "target">, cities?: City[]): Promise<CityPlan> {
  return planCities(cities ?? (await loadCities()), { cc: input.cc, state: input.state, pin: input.pin, radiusKm: input.radiusKm, want: input.target });
}

/** Plan, hold the credits, start the engine jobs and save the search. The hold is given back if no job can start. */
export async function startBulk(cfg: EngineConfig, input: BulkInput, now = Date.now(), cities?: City[]): Promise<Started> {
  const query = input.query.trim().slice(0, 80);
  if (query.length < 2) return { ok: false, status: 400, code: "invalid", error: "Enter what kind of business." };
  if (!isBulkCount(input.target)) return { ok: false, status: 400, code: "invalid", error: "Choose one of the large search sizes." };
  const plan = await planBulk(input, cities);
  if (!plan.cities.length) return { ok: false, status: 400, code: "no_cities", error: "No cities were found for that area. Choose another state or country, or a bigger radius." };

  const hold = holdCredits(input.workspace, TOOL, input.target, now);
  if (!hold.ok) return { ok: false, status: hold.status, code: hold.code, error: hold.error };

  const started = await startJobs(cfg, query, plan.cities, input.withWebsites, input.workspace);
  if (!started.jobs.length) {
    releaseHold(input.workspace, hold.key, now);
    return { ok: false, status: 502, code: "engine_error", error: started.error || "The scraper engine did not accept the search." };
  }
  countUse(input.workspace, TOOL, now);
  const search: BulkSearch = {
    id: randomBytes(8).toString("hex"), createdAt: now, query, where: input.where.slice(0, 120), target: input.target, withWebsites: input.withWebsites,
    cities: plan.cities.length, available: plan.available, note: plan.note, jobs: started.jobs, cancelled: [], heldKey: hold.key, heldUnits: hold.units,
    state: "running", settled: false, delivered: 0, kept: 0, finishedAt: null,
  };
  saveBulk(search);
  return { ok: true, search };
}

async function startJobs(cfg: EngineConfig, query: string, cities: City[], withWebsites: boolean, workspace: WorkspaceId): Promise<{ jobs: BulkJob[]; error: string }> {
  const jobs: BulkJob[] = [];
  let error = "";
  for (let i = 0; i < cities.length; i += CITIES_PER_JOB) {
    const chunk = cities.slice(i, i + CITIES_PER_JOB);
    const res = await engineCall(cfg, "/api/v1/jobs", {
      method: "POST",
      body: JSON.stringify({
        name: jobName(workspace, 5000), // the count in the name is only a ceiling for reading rows back
        keywords: chunk.map((c) => cityKeyword(query, c)),
        lang: "en",
        country: chunk[0].cc.toLowerCase(),
        depth: PAGES_PER_CITY,
        max_time: Math.min(86_400, chunk.length * SECONDS_PER_CITY * (withWebsites ? 3 : 1)),
        email: withWebsites, whatsapp: withWebsites, socials: withWebsites,
      }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { ID?: string; id?: string; error?: string; message?: string } | undefined;
    const id = body?.ID ?? body?.id;
    if (res?.ok && id) jobs.push({ id, cities: chunk.length });
    else error = `The scraper engine rejected the search (${body?.error ?? body?.message ?? (res ? `HTTP ${res.status}` : "not reachable")}).`;
  }
  return { jobs, error };
}

export type JobState = "pending" | "working" | "ok" | "failed" | "cancelled" | "lost";
export interface BulkProgress { jobs: { id: string; cities: number; state: JobState; percent: number; places: number }[]; percent: number; places: number; finished: boolean }

interface RawJob { Status?: string; Progress?: { percent?: number; places?: number } }

/** Where each engine job is. A job the engine no longer has counts as lost (the search ends without it). */
export async function bulkProgress(cfg: EngineConfig, s: BulkSearch): Promise<BulkProgress> {
  const gone = new Set(s.cancelled);
  const out: BulkProgress["jobs"] = [];
  for (let i = 0; i < s.jobs.length; i += 8) {
    const part = await Promise.all(s.jobs.slice(i, i + 8).map(async (j) => {
      if (gone.has(j.id)) return { ...j, state: "cancelled" as JobState, percent: 100, places: 0 };
      const res = await engineCall(cfg, `/api/v1/jobs/${j.id}`).catch(() => null);
      if (!res) return { ...j, state: "working" as JobState, percent: 0, places: 0 }; // the engine is busy or restarting: not a failure
      if (res.status === 404) return { ...j, state: "lost" as JobState, percent: 100, places: 0 };
      const raw = (await res.json().catch(() => null)) as RawJob | null;
      const st = (["pending", "working", "ok", "failed"].includes(String(raw?.Status)) ? raw!.Status : "working") as JobState;
      return { ...j, state: st, percent: st === "ok" ? 100 : Math.round(raw?.Progress?.percent ?? 0), places: raw?.Progress?.places ?? 0 };
    }));
    out.push(...part);
  }
  const places = out.reduce((n, j) => n + j.places, 0);
  const total = out.reduce((n, j) => n + j.cities, 0) || 1;
  const percent = Math.round(out.reduce((n, j) => n + (j.percent * j.cities) / total, 0));
  return { jobs: out, percent, places, finished: out.every((j) => j.state === "ok" || j.state === "failed" || j.state === "cancelled" || j.state === "lost") };
}

/** Every business the finished (and running) jobs have so far, once each, best prospects first. */
export async function bulkLeads(cfg: EngineConfig, s: BulkSearch, progress?: BulkProgress): Promise<FoundBusiness[]> {
  const prog = progress ?? (await bulkProgress(cfg, s));
  const seen = new Set<string>();
  const all: FoundBusiness[] = [];
  const ready = prog.jobs.filter((j) => j.places > 0 || j.state === "ok");
  for (let i = 0; i < ready.length; i += 4) {
    const parts = await Promise.all(ready.slice(i, i + 4).map(async (j) => {
      const dl = await engineCall(cfg, `/api/v1/jobs/${j.id}/download?format=json`).catch(() => null);
      return dl?.ok ? mapRows((await dl.json().catch(() => [])) as Record<string, string>[]) : [];
    }));
    for (const rows of parts) for (const b of rows) {
      const key = b.placeId || `${b.name}|${b.phone}`;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(b);
    }
  }
  return all.sort((a, b) => b.score - a.score);
}

/** Remove the jobs that have not started (the engine runs them one at a time, so most of a big search is waiting). */
async function dropWaiting(cfg: EngineConfig, s: BulkSearch, prog: BulkProgress, onlyIf: (j: BulkProgress["jobs"][number]) => boolean): Promise<number> {
  let n = 0;
  for (const j of prog.jobs) {
    if (j.state !== "pending" || !onlyIf(j)) continue;
    const res = await engineCall(cfg, `/api/v1/jobs/${j.id}`, { method: "DELETE" }).catch(() => null);
    if (res && (res.ok || res.status === 404)) { s.cancelled.push(j.id); n++; }
  }
  return n;
}

export interface BulkView { search: BulkSearch; progress: BulkProgress }

/**
 * Bring a search up to date: read the engine, stop early when it already has enough, and when it is over, settle the credits (once). Called when the list or a search
 * is opened, so a search that finished while nobody was looking is settled the next time the page is open.
 */
export async function refreshBulk(cfg: EngineConfig, id: string, workspace: WorkspaceId, now = Date.now()): Promise<BulkView | null> {
  const s = getBulk(id);
  if (!s) return null;
  if (s.settled) return { search: s, progress: syntheticProgress(s) };
  let progress = await bulkProgress(cfg, s);
  if (s.state === "running" && progress.places >= s.target * ENOUGH && progress.jobs.some((j) => j.state === "pending")) {
    if (await dropWaiting(cfg, s, progress, () => true)) { saveBulk(s); progress = await bulkProgress(cfg, s); }
  }
  if (progress.finished) await settle(cfg, s, workspace, progress, now);
  return { search: getBulk(id) ?? s, progress };
}

async function settle(cfg: EngineConfig, s: BulkSearch, workspace: WorkspaceId, progress: BulkProgress, now: number): Promise<void> {
  const leads = await bulkLeads(cfg, s, progress);
  const delivered = Math.min(leads.length, s.target);
  const { kept } = settleHold(workspace, "lead-finder", s.heldKey, delivered, now);
  s.state = s.state === "stopped" ? "stopped" : "done";
  s.settled = true;
  s.delivered = delivered;
  s.kept = kept;
  s.finishedAt = now;
  saveBulk(s);
}

/** Stop a running search: waiting and running jobs are removed, and the leads the finished jobs already found are delivered and charged. */
export async function stopBulk(cfg: EngineConfig, id: string, workspace: WorkspaceId, now = Date.now()): Promise<BulkView | null> {
  const s = getBulk(id);
  if (!s) return null;
  if (s.settled) return { search: s, progress: syntheticProgress(s) };
  const before = await bulkProgress(cfg, s);
  const keep = before.jobs.filter((j) => j.state === "ok");
  s.state = "stopped";
  for (const j of before.jobs) {
    if (j.state === "ok" || j.state === "failed" || j.state === "cancelled" || j.state === "lost") continue;
    const res = await engineCall(cfg, `/api/v1/jobs/${j.id}`, { method: "DELETE" }).catch(() => null);
    if (res && (res.ok || res.status === 404)) s.cancelled.push(j.id);
  }
  // Only jobs that had finished are read: a job that was running is gone with its half-written rows.
  const done = { jobs: keep, percent: 100, places: keep.reduce((n, j) => n + j.places, 0), finished: true } satisfies BulkProgress;
  await settle(cfg, s, workspace, done, now);
  return { search: getBulk(id) ?? s, progress: syntheticProgress(getBulk(id) ?? s) };
}

/** A finished search is not read from the engine again just to draw its bar. */
function syntheticProgress(s: BulkSearch): BulkProgress {
  return { jobs: s.jobs.map((j) => ({ ...j, state: s.cancelled.includes(j.id) ? "cancelled" : "ok", percent: 100, places: 0 })), percent: 100, places: s.delivered, finished: true };
}
