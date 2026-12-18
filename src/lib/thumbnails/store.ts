// My thumbnails, per reseller workspace (ambientDoc). Saves are revision-checked, so a stale tab can't overwrite newer work. No public pages.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";
import { MAX_VARIANTS_KEPT, type ThumbnailBrief, type ThumbnailProject, type ThumbnailSpec, type ThumbnailVariant, type VariantScore } from "./types";

interface Db { version: 1; projects: ThumbnailProject[] }
const io = ambientDoc("thumbnails", "THUMBNAILS_STORE_PATH", "thumbnails-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, projects: Array.isArray(raw?.projects) ? (raw!.projects as ThumbnailProject[]) : [] };
};
const save = (db: Db) => io.write(db);
export const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x")}`;

export const listProjects = (): ThumbnailProject[] => load().projects.slice().sort((a, b) => b.updatedAt - a.updatedAt);
export const countProjects = (): number => load().projects.length;
export const getProject = (id: string): ThumbnailProject | null => load().projects.find((p) => p.id === id) ?? null;

export function createProject(input: { name: string; brief: ThumbnailBrief }, now = Date.now()): ThumbnailProject {
  const db = load();
  const p: ThumbnailProject = { id: newId("thm"), name: input.name, brief: input.brief, variants: [], status: "draft", rev: 1, createdAt: now, updatedAt: now };
  db.projects.push(p);
  save(db);
  return p;
}

export type SaveResult = { ok: true; project: ThumbnailProject } | { ok: false; reason: "missing" | "conflict" | "variant"; rev?: number };

function mutate(id: string, baseRev: number | null, fn: (p: ThumbnailProject) => boolean | void, now: number): SaveResult {
  const db = load();
  const p = db.projects.find((x) => x.id === id);
  if (!p) return { ok: false, reason: "missing" };
  if (baseRev !== null && baseRev !== p.rev) return { ok: false, reason: "conflict", rev: p.rev };
  if (fn(p) === false) return { ok: false, reason: "variant" };
  p.rev += 1; p.updatedAt = now;
  save(db);
  return { ok: true, project: p };
}

/** Keeps at most MAX_VARIANTS_KEPT variants: the oldest ones that are not favourites go first. */
export function prune(variants: ThumbnailVariant[], max = MAX_VARIANTS_KEPT): ThumbnailVariant[] {
  let extra = variants.length - max;
  if (extra <= 0) return variants;
  const drop = new Set<string>();
  for (const v of variants.slice().sort((a, b) => a.createdAt - b.createdAt)) { if (extra <= 0) break; if (!v.favourite) { drop.add(v.id); extra--; } }
  return variants.filter((v) => !drop.has(v.id));
}

export const renameProject = (id: string, name: string, now = Date.now()) => mutate(id, null, (p) => { p.name = name; }, now);
export const setStatus = (id: string, status: ThumbnailProject["status"], error?: string, now = Date.now()) => mutate(id, null, (p) => { p.status = status; if (error) p.error = error; else delete p.error; }, now);
export const addVariants = (id: string, add: ThumbnailVariant[], now = Date.now()) => mutate(id, null, (p) => { p.variants = prune([...p.variants, ...add]); p.status = "ready"; delete p.error; }, now);

/** Edits one variant's design. Needs the caller's revision. */
export const saveVariantSpec = (id: string, vid: string, spec: ThumbnailSpec, score: VariantScore, baseRev: number, now = Date.now()) =>
  mutate(id, baseRev, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.spec = spec; v.score = score; delete v.quality; delete v.exportUrl; }, now);

/** Saves a fresh quality check of one variant (its design may also have been improved by the engine). */
export const setQuality = (id: string, vid: string, next: ThumbnailVariant, now = Date.now()) =>
  mutate(id, null, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v || !next.quality) return false; v.spec = next.spec; v.quality = next.quality; v.score = next.score; delete v.exportUrl; }, now);

export const setFavourite = (id: string, vid: string, value: boolean, now = Date.now()) =>
  mutate(id, null, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.favourite = value; }, now);

export const removeVariant = (id: string, vid: string, now = Date.now()) =>
  mutate(id, null, (p) => { const n = p.variants.length; p.variants = p.variants.filter((x) => x.id !== vid); if (p.variants.length === n) return false; }, now);

export const replaceVariant = (id: string, vid: string, next: ThumbnailVariant, now = Date.now()) =>
  mutate(id, null, (p) => { const i = p.variants.findIndex((x) => x.id === vid); if (i < 0) return false; p.variants[i] = { ...next, id: vid, favourite: p.variants[i].favourite }; }, now);

export const setExportUrl = (id: string, vid: string, url: string, now = Date.now()) =>
  mutate(id, null, (p) => { const v = p.variants.find((x) => x.id === vid); if (!v) return false; v.exportUrl = url; }, now);

export const markPublished = (id: string, vid: string, videoId: string, now = Date.now()) =>
  mutate(id, null, (p) => { if (!p.variants.some((x) => x.id === vid)) return false; p.published = { videoId, variantId: vid, at: now }; }, now);

export function duplicateVariant(id: string, vid: string, now = Date.now()): SaveResult {
  return mutate(id, null, (p) => {
    const v = p.variants.find((x) => x.id === vid);
    if (!v) return false;
    p.variants = prune([...p.variants, { ...JSON.parse(JSON.stringify(v)) as ThumbnailVariant, id: newId("var"), favourite: false, createdAt: now, exportUrl: undefined }]);
  }, now);
}

export function deleteProject(id: string): boolean {
  const db = load();
  const n = db.projects.length;
  db.projects = db.projects.filter((x) => x.id !== id);
  if (db.projects.length === n) return false;
  save(db);
  return true;
}
