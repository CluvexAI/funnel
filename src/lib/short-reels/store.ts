// Short Video Reels: persistence, one document per workspace (.data/short-reels-store.json for the agency, a separate file for each reseller). Projects, transcripts, moment candidates, reels and the
// verify loops of each reel. Everything runs inside the signed-in account's workspace (ownerRoute), so a reseller reaches only their own videos.

import { ambientDoc } from "@/lib/workspace-context";
import { newId } from "@/lib/webinars/shared";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { uploadDir } from "@/lib/uploads/storage";
import { emptyStages, LIMITS, type Candidate, type Loop, type MediaItem, type Project, type ProjectInput, type Reel, type Stage, type StageState, type Transcript } from "./shared";

interface Db { version: 1; projects: Project[]; transcripts: Transcript[]; candidates: Candidate[]; reels: Reel[]; loops: Loop[]; media: MediaItem[] }
const empty = (): Db => ({ version: 1, projects: [], transcripts: [], candidates: [], reels: [], loops: [], media: [] });
const io = ambientDoc("short-reels", "SHORT_REELS_STORE_PATH", "short-reels-store.json");

export function readSr(): Db {
  try {
    const raw = io.read() as Partial<Db> | null | undefined;
    if (!raw || typeof raw !== "object") return empty();
    const a = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    return { version: 1, projects: a(raw.projects), transcripts: a(raw.transcripts), candidates: a(raw.candidates), reels: a(raw.reels), loops: a(raw.loops), media: a(raw.media) };
  } catch { return empty(); }
}
export function mutateSr<T>(fn: (db: Db) => T): T {
  const db = readSr();
  const before = JSON.stringify(db);
  const r = fn(db);
  if (JSON.stringify(db) !== before) io.write(db);
  return r;
}
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
export const newSrId = (prefix: string): string => newId(prefix);

/** A run that stopped without saying so (the server restarted) is not shown as running forever. */
const STALE_MS = 45 * 60_000;
const settle = (p: Project, now: number): Project => {
  if (p.status !== "running" || now - p.updatedAt < STALE_MS) return p;
  const stages = { ...p.stages };
  for (const k of Object.keys(stages) as Stage[]) if (stages[k] === "running") stages[k] = "failed";
  return { ...p, status: "failed", stages, error: "The run was interrupted (the server restarted). Run it again: the transcript is kept, so it is quicker." };
};

// ─── Projects ───────────────────────────────────────────────────────────────

export interface NewProject extends ProjectInput { mediaId: string; sourceFile: string; sourceName: string; durationSec: number; width: number; height: number; hasAudio: boolean; costEstimate: number }

export function createProject(input: NewProject, now = Date.now()): Project {
  return mutateSr((db) => {
    if (db.projects.length >= LIMITS.recentProjects * 3) db.projects = db.projects.sort((a, b) => b.createdAt - a.createdAt).slice(0, LIMITS.recentProjects * 3 - 1);
    const p: Project = {
      id: newSrId("srp"), mediaId: input.mediaId, name: input.name || input.sourceName.replace(/\.[^.]+$/, "").slice(0, 80) || "Untitled video", sourceFile: input.sourceFile, sourceName: input.sourceName,
      durationSec: input.durationSec, width: input.width, height: input.height, hasAudio: input.hasAudio, goal: input.goal, audience: input.audience, lengthSec: input.lengthSec, count: input.count,
      platforms: input.platforms, format: input.format, captionStyle: input.captionStyle, instructions: input.instructions, status: "draft", stages: emptyStages(), progress: 0, message: "", error: "", costEstimate: input.costEstimate, costActual: 0,
      goalMatchMin: input.goalMatchMin, maxLoops: input.maxLoops, transcriptEngine: "", analysisEngine: "", createdAt: now, updatedAt: now,
    };
    db.projects.push(p);
    return copy(p);
  });
}
/** A project made before the Media library existed has no `mediaId` yet: it is given its place in Media the first time it is read, so everything that works from Media (Create transcript, Use again) works for it too. */
function ensureAdopted(): void {
  const db = readSr();
  if (db.projects.some((p) => !p.mediaId || !db.media.some((m) => m.id === p.mediaId))) mutateSr(adoptLegacy);
}
export const listProjects = (now = Date.now()): Project[] => { ensureAdopted(); return copy(readSr().projects.map((p) => settle(p, now)).sort((a, b) => b.createdAt - a.createdAt).slice(0, LIMITS.recentProjects)); };
export const getProject = (id: string, now = Date.now()): Project | null => { ensureAdopted(); const p = readSr().projects.find((x) => x.id === id); return p ? copy(settle(p, now)) : null; };

export function patchProject(id: string, patch: Partial<Omit<Project, "id" | "createdAt">>, now = Date.now()): Project | null {
  return mutateSr((db) => {
    const p = db.projects.find((x) => x.id === id);
    if (!p) return null;
    Object.assign(p, patch, { updatedAt: now });
    return copy(p);
  });
}
export function setStage(id: string, stage: Stage, state: StageState, message?: string, progress?: number, now = Date.now()): void {
  mutateSr((db) => {
    const p = db.projects.find((x) => x.id === id);
    if (!p) return;
    p.stages[stage] = state;
    if (message !== undefined) p.message = message;
    if (progress !== undefined) p.progress = Math.max(0, Math.min(100, Math.round(progress)));
    p.updatedAt = now;
  });
}

/** Deletes a project and everything of it. Returns the files to remove from the uploads folder. */
export function deleteProject(id: string): string[] | null {
  return mutateSr((db) => {
    const p = db.projects.find((x) => x.id === id);
    if (!p) return null;
    const reels = db.reels.filter((r) => r.projectId === id);
    // The reels and covers go; the source video stays in the Media library.
    const files = reels.flatMap((r) => [r.file, r.thumb, r.thumbWide]).filter((f): f is string => !!f);
    const ids = new Set(reels.map((r) => r.id));
    db.projects = db.projects.filter((x) => x.id !== id);
    db.transcripts = db.transcripts.filter((t) => t.projectId !== id);
    db.candidates = db.candidates.filter((c) => c.projectId !== id);
    db.reels = db.reels.filter((r) => r.projectId !== id);
    db.loops = db.loops.filter((l) => !ids.has(l.reelId));
    return files;
  });
}

// ─── Transcript, candidates, reels, loops ───────────────────────────────────

export const getTranscript = (projectId: string): Transcript | null => copy(readSr().transcripts.find((t) => t.projectId === projectId) ?? null);
export function saveTranscript(t: Transcript): void { mutateSr((db) => { db.transcripts = db.transcripts.filter((x) => x.projectId !== t.projectId).concat(t); }); }

export const listCandidates = (projectId: string): Candidate[] => copy(readSr().candidates.filter((c) => c.projectId === projectId).sort((a, b) => b.virality - a.virality));
export function saveCandidates(projectId: string, list: Candidate[]): void { mutateSr((db) => { db.candidates = db.candidates.filter((c) => c.projectId !== projectId).concat(list); }); }
export function markSelected(projectId: string, ids: readonly string[]): void {
  mutateSr((db) => { let rank = 0; for (const c of db.candidates) if (c.projectId === projectId) { c.selected = ids.includes(c.id); c.rank = c.selected ? ++rank : 0; } });
}

export const listReels = (projectId: string): Reel[] => copy(readSr().reels.filter((r) => r.projectId === projectId).sort((a, b) => a.index - b.index));
export const getReel = (id: string): Reel | null => copy(readSr().reels.find((r) => r.id === id) ?? null);
export function saveReels(projectId: string, reels: Reel[]): void { mutateSr((db) => { db.reels = db.reels.filter((r) => r.projectId !== projectId).concat(reels); }); }
export function patchReel(id: string, patch: Partial<Omit<Reel, "id" | "projectId" | "createdAt">>, now = Date.now()): Reel | null {
  return mutateSr((db) => {
    const r = db.reels.find((x) => x.id === id);
    if (!r) return null;
    Object.assign(r, patch, { updatedAt: now });
    return copy(r);
  });
}
export function addLoop(l: Loop): void { mutateSr((db) => { db.loops.push(l); }); }
export const listLoops = (reelId: string): Loop[] => copy(readSr().loops.filter((l) => l.reelId === reelId).sort((a, b) => a.loopNo - b.loopNo));
export function resetLoops(reelId: string): void { mutateSr((db) => { db.loops = db.loops.filter((l) => l.reelId !== reelId); }); }

/** When a brand or workspace is wiped: nothing to do here, the document is the workspace's own. */
export const countProjects = (): number => readSr().projects.length;

// ─── Media library ──────────────────────────────────────────────────────────

/** A video made before the library existed (a project's own source file) joins the library, so nothing that was uploaded is missing from it. */
function adoptLegacy(db: Db): void {
  for (const p of db.projects) {
    if (p.mediaId && db.media.some((m) => m.id === p.mediaId)) continue;
    let m = db.media.find((x) => x.file === p.sourceFile);
    if (!m) {
      const f = path.join(uploadDir(), path.basename(p.sourceFile));
      m = { id: newSrId("srm"), name: p.sourceName, file: p.sourceFile, sizeBytes: existsSync(f) ? statSync(f).size : 0, durationSec: p.durationSec, width: p.width, height: p.height, hasAudio: p.hasAudio, source: "upload", link: "", status: "ready", error: "", uploadId: "", createdAt: p.createdAt };
      db.media.push(m);
    }
    p.mediaId = m.id;
  }
}

/** A download that was running when the server restarted never finishes: it is shown as failed, with the reason, instead of "downloading" for ever. `alive` says which downloads are still running. */
export function listMedia(alive: (uploadId: string) => boolean = () => false, now = Date.now()): MediaItem[] {
  return mutateSr((db) => {
    adoptLegacy(db);
    for (const m of db.media) if (m.status === "downloading" && !alive(m.uploadId) && now - m.createdAt > 30_000) { m.status = "failed"; m.error = "The download was interrupted (the server restarted). Paste the link again."; }
    return copy([...db.media].sort((a, b) => b.createdAt - a.createdAt));
  });
}
export const getMedia = (id: string): MediaItem | null => copy(readSr().media.find((m) => m.id === id) ?? null);
export function addMedia(item: Omit<MediaItem, "id" | "createdAt" | "status" | "error" | "uploadId"> & Partial<Pick<MediaItem, "status" | "error" | "uploadId">>, now = Date.now()): MediaItem {
  return mutateSr((db) => { const m: MediaItem = { status: "ready", error: "", uploadId: "", ...item, id: newSrId("srm"), createdAt: now }; db.media.push(m); return copy(m); });
}
export function updateMedia(id: string, patch: Partial<Omit<MediaItem, "id" | "createdAt">>): MediaItem | null {
  return mutateSr((db) => { const m = db.media.find((x) => x.id === id); if (!m) return null; Object.assign(m, patch); return copy(m); });
}
/** What the user's Media takes of their quota: every video that has arrived. */
export const mediaUsedBytes = (): number => readSr().media.filter((m) => m.status === "ready").reduce((s, m) => s + m.sizeBytes, 0);
/** The projects that cut reels from this video. */
export const mediaUsedBy = (id: string): { id: string; name: string }[] => readSr().projects.filter((p) => p.mediaId === id).map((p) => ({ id: p.id, name: p.name }));
/** Removes a video from the library and returns its file to delete, or null when it is not there. */
export function deleteMedia(id: string): string | null {
  return mutateSr((db) => { const m = db.media.find((x) => x.id === id); if (!m) return null; db.media = db.media.filter((x) => x.id !== id); return m.file; });
}
