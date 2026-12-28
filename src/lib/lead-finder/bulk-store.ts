// Large searches (hundreds to thousands of leads): the list of searches a workspace has started. Only the plan and the engine's job ids are kept here;
// the businesses themselves stay in the engine's jobs and are read from there when someone opens or downloads the search.

import { ambientDoc } from "@/lib/workspace-context";

export interface BulkJob { id: string; cities: number }

export interface BulkSearch {
  id: string;
  createdAt: number;
  query: string;
  /** What was searched, for display: "Maharashtra, India", "India", or "Pin 18.52, 73.86 (200 km)". */
  where: string;
  target: number;
  withWebsites: boolean;
  cities: number;
  /** Cities the area has in the city list. */
  available: number;
  note: string;
  jobs: BulkJob[];
  /** Engine jobs removed before they ran (the search already had enough, or it was stopped). */
  cancelled: string[];
  /** The credits held when it started (null: the agency, which is not metered). */
  heldKey: string | null;
  heldUnits: number;
  state: "running" | "done" | "stopped";
  settled: boolean;
  /** Leads delivered, and the credits kept for them. Set when the search ends. */
  delivered: number;
  kept: number;
  finishedAt: number | null;
}

interface BulkDb { version: 1; searches: BulkSearch[] }

const io = ambientDoc("lead-finder-bulk", "LEAD_FINDER_BULK_STORE_PATH", "lead-finder-bulk-store.json");
export const MAX_KEPT = 30;

function load(): BulkDb {
  const raw = io.read() as Partial<BulkDb> | null;
  return { version: 1, searches: Array.isArray(raw?.searches) ? raw!.searches : [] };
}

export const listBulk = (): BulkSearch[] => load().searches.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getBulk = (id: string): BulkSearch | undefined => load().searches.find((x) => x.id === id);

/** Add or replace a search. Past MAX_KEPT, the oldest finished ones are dropped (a running one never is). */
export function saveBulk(s: BulkSearch): void {
  const db = load();
  const i = db.searches.findIndex((x) => x.id === s.id);
  if (i >= 0) db.searches[i] = s; else db.searches.push(s);
  if (db.searches.length > MAX_KEPT) {
    const old = db.searches.filter((x) => x.state !== "running").sort((a, b) => a.createdAt - b.createdAt);
    for (const o of old) {
      if (db.searches.length <= MAX_KEPT) break;
      db.searches.splice(db.searches.findIndex((x) => x.id === o.id), 1);
    }
  }
  io.write(db);
}

export function removeBulk(id: string): boolean {
  const db = load();
  const n = db.searches.length;
  db.searches = db.searches.filter((x) => x.id !== id);
  if (db.searches.length === n) return false;
  io.write(db);
  return true;
}
