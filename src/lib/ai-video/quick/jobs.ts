// AI Video Creation > Quick Studio: the generation jobs of this reseller workspace (ambientDoc). A job is one Kie AI task. It is created by POST /api/ai-video/quick/jobs
// and moved forward each time the browser asks for it (run.ts), so nothing waits inside a request and a reload or a restart loses nothing.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";

export type JobKind = "image" | "video";
export type JobStatus = "running" | "done" | "failed";

export interface QuickJob {
  id: string;
  kind: JobKind;
  prompt: string;
  model: string;
  aspect: string;
  /** Video only. */
  seconds?: number;
  status: JobStatus;
  /** Kie AI's task id: server only, never sent to the browser. */
  taskId: string;
  /** The saved result, an upload of this workspace (/api/uploads/...). */
  url?: string;
  mime?: string;
  error?: string;
  /** Ledger key of the charge (null for the agency, which is not metered). */
  creditKey: string | null;
  credits: number;
  /** Made with a Character ID (characters/run.ts): which character, and what for. */
  characterId?: string;
  step?: "sheet" | "scene" | "angle" | "clip" | "voiced";
  /** A voiced clip is two Kie tasks: "speech" (the line spoken in the chosen voice), then "video" (the picture lip-synced to it). */
  phase?: "speech" | "video";
  /** A voiced clip: the picture (an upload of this workspace) the video is made from. */
  voicePic?: string;
  /** Made for a Long video scene: not shown in the Quick Studio list. */
  hidden?: boolean;
  createdAt: number;
  updatedAt: number;
}

/** What the browser may see of a job. */
export type PublicJob = Omit<QuickJob, "taskId" | "creditKey">;

interface Db { version: 1; jobs: QuickJob[] }
const io = ambientDoc("ai-video-quick", "AI_VIDEO_QUICK_STORE_PATH", "ai-video-quick-store.json");
export const MAX_JOBS = 80;

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, jobs: Array.isArray(raw?.jobs) ? (raw!.jobs as QuickJob[]) : [] };
};
const save = (db: Db) => io.write(db);

export const newJobId = (): string => `qj_${randomBytes(7).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x")}`;
export const publicJob = ({ taskId: _t, creditKey: _c, ...rest }: QuickJob): PublicJob => rest;

export const listJobs = (): QuickJob[] => load().jobs.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getJob = (id: string): QuickJob | null => load().jobs.find((j) => j.id === id) ?? null;
export const countRunning = (): number => load().jobs.filter((j) => j.status === "running").length;

/** Keeps the newest MAX_JOBS; a running job is never dropped. */
export function prune(jobs: QuickJob[], max = MAX_JOBS): QuickJob[] {
  let extra = jobs.length - max;
  if (extra <= 0) return jobs;
  const drop = new Set<string>();
  for (const j of jobs.slice().sort((a, b) => a.createdAt - b.createdAt)) { if (extra <= 0) break; if (j.status !== "running") { drop.add(j.id); extra--; } }
  return jobs.filter((j) => !drop.has(j.id));
}

export function addJob(job: QuickJob): void {
  const db = load();
  db.jobs = prune([...db.jobs, job]);
  save(db);
}

export function updateJob(id: string, patch: Partial<Omit<QuickJob, "id">>, now = Date.now()): QuickJob | null {
  const db = load();
  const j = db.jobs.find((x) => x.id === id);
  if (!j) return null;
  Object.assign(j, patch, { updatedAt: now });
  save(db);
  return j;
}

export function removeJob(id: string): QuickJob | null {
  const db = load();
  const j = db.jobs.find((x) => x.id === id);
  if (!j) return null;
  db.jobs = db.jobs.filter((x) => x.id !== id);
  save(db);
  return j;
}
