// Quick Studio > Long video: a video of up to 10 minutes made from many short Kie AI clips (one per scene) joined into one file. This is the store of those
// projects, per reseller workspace (ambientDoc). Each scene is run as an ordinary Quick Studio job (jobs.ts), so credits, refunds and saving work as they do there.

import { randomBytes } from "node:crypto";
import { ambientDoc } from "@/lib/workspace-context";

export const MIN_TOTAL_SECONDS = 10;
export const MAX_TOTAL_SECONDS = 600;
export const MAX_SCENES = 80;
export const MAX_LONG_PROJECTS = 20;

export type SceneStatus = "pending" | "running" | "done" | "failed";
/** draft: planned, nothing charged. running: scenes are being made. joining: all scenes made, being joined. done / failed (some scenes could not be made, or the join failed) / cancelled. */
export type LongStatus = "draft" | "running" | "joining" | "done" | "failed" | "cancelled";

export interface Scene {
  id: string;
  /** What this scene shows (the shared style is added when the clip is asked for). */
  prompt: string;
  seconds: number;
  status: SceneStatus;
  /** The Quick Studio job making this scene's clip. */
  jobId?: string;
  /** The finished clip (an upload of this workspace). Kept here, so the job record can be dropped from the jobs list. */
  url?: string;
  error?: string;
  /** How many times the clip was asked for. */
  tries: number;
  /** Image to video: the picture this scene's clip starts from (a reference from images.ts). */
  imageRef?: string;
  /** UGC ad: "talk" (the creator says `line`), "broll" (a product or lifestyle shot), "cta" (the end card, drawn locally, no clip). */
  kind?: "talk" | "broll" | "cta";
  /** talk: what the creator says (also the caption). cta: the end-card text. */
  line?: string;
}

/** What a UGC ad needs after it is planned: the look and the product it is about. The script lives in the scenes. */
export interface UgcSettings {
  template: string;
  product: string;
  offer: string;
  cta: string;
  brandColor: string;
  captions: "bold" | "clean" | "none";
  aiTag: boolean;
  /** A KIE_VOICES id: the talk lines are spoken in that preset voice. */
  voice?: string;
  /** Product photos (references from images.ts); the first also goes to the creator picture when the creator holds the product. */
  productRefs: string[];
  productInHand: boolean;
  /** The captions as an .srt upload, saved when the ad is finished. */
  srtUrl?: string;
}

export interface LongVideo {
  id: string;
  title: string;
  idea: string;
  /** Said once for the whole video and put in front of every scene, so the clips look like one film. */
  style: string;
  aspect: "16:9" | "9:16" | "1:1";
  model: string;
  status: LongStatus;
  scenes: Scene[];
  /** The joined video (an upload of this workspace). */
  url?: string;
  durationSec?: number;
  error?: string;
  /** Build Credits the whole video needs (scenes x the clip price). 0 for the agency. */
  estimate: number;
  planner: "claude" | "builtin";
  /** "images": made from the person's pictures (one clip each), not planned from an idea. "character": a Character ID says a script, one line per clip. Omitted for a text video. */
  source?: "images" | "character" | "ugc";
  ugc?: UgcSettings;
  /** Character video: the character, and the finished picture (a hidden Quick Studio job) every clip starts from. */
  characterId?: string;
  pictureJobId?: string;
  /** false: keep each clip as its own video and do not join them (Image to video with "a separate video from each picture"). Omitted means join. */
  join?: boolean;
  joinStartedAt?: number;
  createdAt: number;
  updatedAt: number;
}

interface Db { version: 1; projects: LongVideo[] }
const io = ambientDoc("ai-video-long", "AI_VIDEO_LONG_STORE_PATH", "ai-video-long-store.json");

const load = (): Db => {
  const raw = io.read() as Partial<Db> | null;
  return { version: 1, projects: Array.isArray(raw?.projects) ? (raw!.projects as LongVideo[]) : [] };
};
const save = (db: Db) => io.write(db);

const rid = (p: string) => `${p}_${randomBytes(6).toString("base64url").replace(/[^a-zA-Z0-9]/g, "x")}`;
export const newLongId = () => rid("lv");
export const newSceneId = () => rid("sc");

/** What the browser may see: the same, without each scene's internal job id. */
export const publicLong = (p: LongVideo): Omit<LongVideo, "scenes" | "joinStartedAt" | "pictureJobId"> & { scenes: Omit<Scene, "jobId">[] } => {
  const { joinStartedAt: _j, pictureJobId: _p, scenes, ...rest } = p;
  return { ...rest, scenes: scenes.map(({ jobId: _id, ...s }) => s) };
};

export const listLong = (): LongVideo[] => load().projects.slice().sort((a, b) => b.createdAt - a.createdAt);
export const getLong = (id: string): LongVideo | null => load().projects.find((p) => p.id === id) ?? null;

/** Keeps the newest MAX_LONG_PROJECTS; one that is running or joining is never dropped. */
export function prune(list: LongVideo[], max = MAX_LONG_PROJECTS): LongVideo[] {
  let extra = list.length - max;
  if (extra <= 0) return list;
  const drop = new Set<string>();
  for (const p of list.slice().sort((a, b) => a.createdAt - b.createdAt)) { if (extra <= 0) break; if (p.status !== "running" && p.status !== "joining") { drop.add(p.id); extra--; } }
  return list.filter((p) => !drop.has(p.id));
}

export function addLong(p: LongVideo): void {
  const db = load();
  db.projects = prune([...db.projects, p]);
  save(db);
}

/** Changes a project in one read-modify-write. The function may change it in place. Returns the saved project, or null when it is gone. */
export function mutateLong(id: string, fn: (p: LongVideo) => void, now = Date.now()): LongVideo | null {
  const db = load();
  const p = db.projects.find((x) => x.id === id);
  if (!p) return null;
  fn(p);
  p.updatedAt = now;
  save(db);
  return p;
}

export function removeLong(id: string): LongVideo | null {
  const db = load();
  const p = db.projects.find((x) => x.id === id);
  if (!p) return null;
  db.projects = db.projects.filter((x) => x.id !== id);
  save(db);
  return p;
}
