// Page Optimizer runs, per reseller workspace (ambientDoc). Re-checking the same page for the same search links the new run to the last one, so the change
// in score and the checks that now pass are shown. Capped, so the document stays small.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import type { PageCheck, Coverage, Intent } from "./check";
import type { FixKit } from "./kit";
import type { PageRun, PageRunInput } from "./run";

export interface SavedPage {
  id: string;
  createdAt: number;
  input: Omit<PageRunInput, "facts"> & { facts: string[] };
  finalUrl: string;
  engine?: "built-in" | "claude";
  score: number | null;
  checks: PageCheck[];
  coverage: { q: string; status: Coverage }[];
  kit: FixKit;
  candidates: string[];
  summary: PageRun["summary"];
  /** The earlier run of the same page and search: its score, date and which checks passed then. */
  previous?: { id: string; createdAt: number; score: number | null; passed: string[] };
}

interface Db { version: 1; items: SavedPage[] }
const io = ambientDoc("seo-geo-pages", "SEO_GEO_PAGES_PATH", "seo-geo-pages.json");
const MAX_ITEMS = 40;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, items: Array.isArray(raw?.items) ? raw!.items : [] };
};

const keyOf = (url: string, keyword: string): string => `${url.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase()}|${keyword.toLowerCase().trim()}`;

export const listPages = (): SavedPage[] => load().items.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getPage = (id: string): SavedPage | undefined => load().items.find((x) => x.id === id);

export function savePage(input: PageRunInput, run: PageRun, now = Date.now()): SavedPage {
  const db = load();
  const before = db.items.filter((x) => keyOf(x.input.url, x.input.keyword) === keyOf(input.url, input.keyword)).sort((a, b) => b.createdAt - a.createdAt)[0];
  const item: SavedPage = {
    id: `pg_${randomBytes(9).toString("base64url")}`, createdAt: now, input, finalUrl: run.finalUrl, engine: run.engine, score: run.result.score, checks: run.result.checks, coverage: run.result.coverage, kit: run.kit,
    candidates: run.candidates, summary: run.summary,
    ...(before ? { previous: { id: before.id, createdAt: before.createdAt, score: before.score, passed: before.checks.filter((c) => c.status === "pass").map((c) => c.id) } } : {}),
  };
  db.items = [item, ...db.items].slice(0, MAX_ITEMS);
  io.write(db);
  return item;
}

export function deletePage(id: string): boolean {
  const db = load();
  const before = db.items.length;
  db.items = db.items.filter((x) => x.id !== id);
  if (db.items.length === before) return false;
  io.write(db);
  return true;
}

export type { Intent };
