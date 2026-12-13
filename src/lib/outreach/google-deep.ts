// A deep Google search for the Prospects form, run on the server as one job with progress. One Google query shows about a hundred results at most and a
// narrow one (title + email + place + phone) leaves a handful, so the job reads every page of a query, then the next query variant (serp-plan.ts),
// and merges the people by profile link until about a hundred are found, the variants run out, today's Google searches do, or the person stops it.
// The page starts it, polls its progress and shows the people when it is done: no ten-request loop in the browser, no lost search when the tab is slow.
// The job runs inside the workspace that started it (AsyncLocalStorage keeps it through the awaits) and is only visible to that workspace.

import { currentWorkspace } from "@/lib/workspace-context";
import type { WorkspaceId } from "@/lib/workspace";
import { googleFind, type Deps } from "./google-find";
import type { LeftOut, Metered } from "./extras";
import type { LiRecord } from "./linkedin-db";
import { newId } from "./model";

export const DEEP_WANT = 100;
const LAST_PAGE = 9;
const MAX_MS = 10 * 60_000;
const KEEP_MS = 30 * 60_000;

export interface DeepState {
  id: string;
  status: "running" | "done" | "stopped" | "failed";
  /** Where it is: the variant (counted from 1), how many there are, its wording, and the Google page being read (from 1). */
  variant: number; variants: number; label: string; page: number;
  /** Of the people found, how many show an email / a phone number in their Google text. */
  withEmail: number; withPhone: number;
  people: number; pages: number; results: number; hits: number; added: number; left: number; readBy: number; odd: number;
  q: string; provider: string; country: string; dbError: string; used: number; limit: number;
  /** Why it stopped before the number wanted ("" when it reached it or ran out of results). */
  stop: string;
  agentWhy: string;
  /** Where "Find more" continues from; `exhausted` when every variant is used up. */
  nextVariant: number; nextPage: number; exhausted: boolean;
  leftOut: LeftOut[];
  /** The people found, in the order found: only sent once the job has ended. */
  rows: LiRecord[];
  startedAt: number; updatedAt: number;
}

interface Job { ws: WorkspaceId; state: DeepState; stopped: boolean }
const jobs = new Map<string, Job>();

const blank = (id: string, now: number, variant: number): DeepState => ({ id, status: "running", variant: variant + 1, variants: 1, label: "", page: 1, withEmail: 0, withPhone: 0, people: 0, pages: 0, results: 0, hits: 0, added: 0, left: 0, readBy: 0, odd: 0, q: "", provider: "", country: "", dbError: "", used: 0, limit: 0, stop: "", agentWhy: "", nextVariant: variant, nextPage: 0, exhausted: false, leftOut: [], rows: [], startedAt: now, updatedAt: now });

function sweep(now: number) { for (const [id, j] of jobs) if (j.state.status !== "running" && now - j.state.updatedAt > KEEP_MS) jobs.delete(id); }

export interface DeepInput { filters: unknown; text?: unknown; useAi?: boolean; variant?: unknown; page?: unknown; strict?: boolean }

/** Starts the search and returns at once; poll `deepStatus`. A search already running for this workspace is returned instead of starting a second one. */
export function deepStart(input: DeepInput, meter: Metered, deps: Deps = {}): DeepState {
  const ws = currentWorkspace();
  const now = deps.now ?? Date.now();
  sweep(now);
  for (const j of jobs.values()) if (j.ws === ws && j.state.status === "running") return { ...j.state, rows: [] };
  const variant = Math.max(0, Math.min(11, Math.floor(Number(input.variant) || 0)));
  const page = Math.max(0, Math.min(LAST_PAGE, Math.floor(Number(input.page) || 0)));
  const job: Job = { ws, state: blank(newId("gd"), now, variant), stopped: false };
  jobs.set(job.state.id, job);
  void run(job, input, variant, page, meter, deps).catch((e) => { job.state.status = "failed"; job.state.stop = e instanceof Error ? e.message : "The search failed."; job.state.updatedAt = Date.now(); });
  return { ...job.state, rows: [] };
}

export function deepStatus(id: unknown): DeepState | null {
  const j = typeof id === "string" ? jobs.get(id) : undefined;
  if (!j || j.ws !== currentWorkspace()) return null;
  return { ...j.state, rows: j.state.status === "running" ? [] : j.state.rows };
}

/** Asks a running search to stop after the page it is reading; what it found so far is kept and shown. */
export function deepStop(id: unknown): boolean {
  const j = typeof id === "string" ? jobs.get(id) : undefined;
  if (!j || j.ws !== currentWorkspace()) return false;
  j.stopped = true;
  return true;
}

async function run(job: Job, input: DeepInput, variant0: number, page0: number, meter: Metered, deps: Deps) {
  const s = job.state;
  const seen = new Set<string>();
  const started = Date.now();
  let vi = variant0, next = page0, nVar = 1, exhausted = false;
  const tick = () => { s.updatedAt = Date.now(); };
  outer: while (vi < nVar && seen.size < DEEP_WANT) {
    let dry = 0;
    while (next <= LAST_PAGE && seen.size < DEEP_WANT) {
      if (job.stopped) { s.stop = "Stopped."; break outer; }
      if (Date.now() - started > MAX_MS) { s.stop = "It ran for ten minutes, so it stopped. What was found is saved."; break outer; }
      s.variant = vi + 1; s.page = next + 1; tick();
      const r = await googleFind(input.filters, next, input.useAi !== false, meter, deps, input.text, { variant: vi, strict: input.strict === true });
      if (!r.ok) { s.stop = r.error; break outer; }
      if (r.skipped) { if (s.pages === 0 || !r.why.startsWith("Serpent already")) s.stop = r.why; break outer; } // Serpent reads all ten pages in its first call
      s.pages++; next++; nVar = Math.max(1, r.variants); s.variants = nVar; s.label = r.variantLabel;
      s.results += r.results; s.hits += r.found; s.added += r.added; s.left += r.filtered; s.readBy += r.readBy;
      s.q = r.q; s.provider = r.provider || s.provider; s.country = r.country || s.country; s.used = r.used; s.limit = r.limit;
      s.odd += r.diag.otherLinkedin + r.diag.otherSites;
      if (r.dbError) s.dbError = r.dbError;
      if (r.diag.agentWhy) s.agentWhy = r.diag.agentWhy;
      for (const x of r.leftOut) if (s.leftOut.length < 200 && !s.leftOut.some((y) => y.url === x.url)) s.leftOut.push(x);
      for (const x of r.rows) if (!seen.has(x.id)) { seen.add(x.id); s.rows.push(x); }
      s.people = seen.size; tick();
      if (r.results === 0) { next = LAST_PAGE + 1; break; } // Google has no more results for this variant
      dry = r.found === 0 ? dry + 1 : 0;
      if (dry >= 2) { next = LAST_PAGE + 1; break; } // two pages in a row with no LinkedIn profile: this variant is used up
    }
    if (seen.size >= DEEP_WANT) break; // the number wanted was reached inside this variant: "Find more" continues here
    if (next > LAST_PAGE) { vi++; next = 0; }
  }
  // People whose Google text shows an email or a phone number come first.
  const score = (x: LiRecord) => (x.email ? 2 : 0) + (x.phone ? 1 : 0);
  s.rows = s.rows.map((x, i) => ({ x, i })).sort((a, b) => score(b.x) - score(a.x) || a.i - b.i).map((o) => o.x);
  s.withEmail = s.rows.filter((x) => x.email).length; s.withPhone = s.rows.filter((x) => x.phone).length;
  exhausted = vi >= nVar && !s.stop;
  s.nextVariant = exhausted ? 0 : vi; s.nextPage = exhausted ? 0 : next; s.exhausted = exhausted;
  s.status = s.stop === "Stopped." ? "stopped" : "done";
  tick();
}
