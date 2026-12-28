// AI Coding Agent projects and run history, per reseller workspace (ambientDoc). The files themselves live in the runner,
// under PROJECTS_ROOT/<workspace>/<project id>; this store only keeps the list, the conversation to resume, and what each
// run cost, so a reseller sees their own projects and nobody else's.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import { isKind, type ProjectKind } from "./templates";

export interface CodingProject {
  id: string;
  name: string;
  /** What the project started as (see templates.ts); absent on projects made before kinds existed. */
  kind?: ProjectKind;
  createdAt: number;
  updatedAt: number;
  /** The runner's conversation to continue; lost when the runner restarts, then a new one starts. */
  sessionId?: string;
  runs: number;
  costUsd: number;
  credits: number;
}
export interface RunRecord {
  id: string;
  projectId: string;
  userId: string;
  startedAt: number;
  endedAt: number;
  ok: boolean;
  costUsd: number;
  credits: number;
  inputTokens: number;
  outputTokens: number;
  note: string;
  /** What each subagent used in this run (admin view only; the reseller is not shown tokens). */
  subagents?: SubagentUse[];
}
export interface SubagentUse { name: string; tokens: number; toolUses: number }
interface Db { version: 1; projects: CodingProject[]; runs: RunRecord[] }

const io = ambientDoc("ai-coding", "AI_CODING_STORE_PATH", "ai-coding.json");
export const MAX_PROJECTS = 20;
export const MAX_RUNS = 300;

const clean = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
/** Matches the runner's id rule (letters, digits, "_" and "-"). */
export const PROJECT_ID = /^p_[a-f0-9]{12}$/;

const read = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return {
    version: 1,
    projects: Array.isArray(raw?.projects) ? raw!.projects.filter((p) => p && PROJECT_ID.test(p.id)) : [],
    runs: Array.isArray(raw?.runs) ? raw!.runs.filter((r) => r && typeof r.id === "string") : [],
  };
};
const write = (db: Db) => io.write({ ...db, runs: db.runs.slice(-MAX_RUNS) });

export const listProjects = (): CodingProject[] => read().projects.slice().sort((a, b) => b.updatedAt - a.updatedAt);
export const getProject = (id: string): CodingProject | null => read().projects.find((p) => p.id === id) ?? null;

export type Created = { ok: true; project: CodingProject } | { ok: false; error: string; code: "invalid" | "limit" };

export function createProject(input: { name?: unknown; kind?: unknown }, now = Date.now()): Created {
  const name = clean(input.name, 60);
  if (!name) return { ok: false, error: "Give the project a name.", code: "invalid" };
  if (input.kind !== undefined && !isKind(input.kind)) return { ok: false, error: "Choose a kind of project from the list.", code: "invalid" };
  const db = read();
  if (db.projects.length >= MAX_PROJECTS) return { ok: false, error: `You can keep up to ${MAX_PROJECTS} projects. Delete one first.`, code: "limit" };
  const project: CodingProject = { id: `p_${randomBytes(6).toString("hex")}`, name, ...(input.kind ? { kind: input.kind } : {}), createdAt: now, updatedAt: now, runs: 0, costUsd: 0, credits: 0 };
  db.projects.push(project);
  write(db);
  return { ok: true, project };
}

export function renameProject(id: string, name: unknown, now = Date.now()): CodingProject | null {
  const db = read();
  const p = db.projects.find((x) => x.id === id);
  const next = clean(name, 60);
  if (!p || !next) return null;
  p.name = next;
  p.updatedAt = now;
  write(db);
  return p;
}

/** Forget the project. Its files stay in the runner until an admin clears them; the id is never reused. */
export function deleteProject(id: string): boolean {
  const db = read();
  const before = db.projects.length;
  db.projects = db.projects.filter((p) => p.id !== id);
  db.runs = db.runs.filter((r) => r.projectId !== id);
  if (db.projects.length === before) return false;
  write(db);
  return true;
}

export function setSession(id: string, sessionId: string | undefined, now = Date.now()): void {
  const db = read();
  const p = db.projects.find((x) => x.id === id);
  if (!p) return;
  p.sessionId = sessionId;
  p.updatedAt = now;
  write(db);
}

export function recordRun(run: Omit<RunRecord, "note"> & { note?: string }): void {
  const db = read();
  const p = db.projects.find((x) => x.id === run.projectId);
  if (!p) return;
  p.runs += 1;
  p.costUsd = Math.round((p.costUsd + num(run.costUsd)) * 10_000) / 10_000;
  p.credits += num(run.credits);
  p.updatedAt = run.endedAt;
  db.runs.push({ ...run, costUsd: num(run.costUsd), credits: num(run.credits), inputTokens: num(run.inputTokens), outputTokens: num(run.outputTokens), note: clean(run.note, 200), ...(run.subagents?.length ? { subagents: run.subagents.slice(0, 8).map((u) => ({ name: clean(u.name, 40), tokens: num(u.tokens), toolUses: num(u.toolUses) })) } : {}) });
  write(db);
}

export const runsOf = (projectId: string, limit = 50): RunRecord[] => read().runs.filter((r) => r.projectId === projectId).slice(-limit).reverse();
