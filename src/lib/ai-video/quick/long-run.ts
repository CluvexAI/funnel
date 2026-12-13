// Quick Studio > Long video: create a project (plan the scenes, nothing charged), start it (check the balance), move it forward each time the screen asks
// (start scene clips a few at a time, collect finished ones, retry a failed clip once), and join the clips when every scene is made. Server only.

import { kieConfigured } from "@/lib/ai-images/kie";
import { KIE_I2V_MODEL, KIE_I2V_MODELS, KIE_VIDEO_MODEL, KIE_VIDEO_MODELS } from "@/lib/ai-images/kie-models";
import { creditsFor } from "@/lib/credits/meter";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { newStoredName } from "@/lib/uploads/rules";
import { saveUploadBytes } from "@/lib/uploads/storage";
import { localFileOf } from "@/lib/content-studio/video-edit";
import type { WorkspaceId } from "@/lib/workspace";
import { getImage } from "./images";
import { removeJob } from "./jobs";
import { joinClips } from "./join";
import { addLong, getLong, mutateLong, newLongId, newSceneId, type LongVideo, type Scene } from "./long-store";
import { planScenes, sizeLong } from "./long-plan";
import { advanceJob, priceFor, startJob } from "./run";

/** Scene clips made at the same time by one project. */
export const LONG_CONCURRENCY = 3;
/** A clip that failed is asked for once more by itself; after that it waits for the person to press Retry. */
export const MAX_TRIES = 2;
const JOIN_STALE_MS = 20 * 60_000;
const ASPECTS = ["16:9", "9:16", "1:1"] as const;

export type Failure = { ok: false; status: 400 | 402 | 404 | 409 | 503; code: "invalid" | "credits" | "not_found" | "state" | "config"; error: string };
export type Made = { ok: true; project: LongVideo } | Failure;

const clean = (s: unknown, n: number): string => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, n) : "");

export async function createLong(ws: WorkspaceId, input: { idea?: unknown; totalSeconds?: unknown; aspect?: unknown; model?: unknown; title?: unknown }, env: Record<string, string | undefined> = process.env): Promise<Made> {
  if (!kieConfigured(env)) return { ok: false, status: 503, code: "config", error: "AI video making is not set up yet. Ask your admin." };
  const idea = clean(input.idea, 2000);
  if (idea.length < 8) return { ok: false, status: 400, code: "invalid", error: "Describe the video: what it shows and what happens (at least a sentence)." };
  const model = typeof input.model === "string" && input.model.trim() ? input.model.trim() : KIE_VIDEO_MODEL;
  if (!KIE_VIDEO_MODELS.some((m) => m.id === model)) return { ok: false, status: 400, code: "invalid", error: "That model is not available." };
  const aspect = ASPECTS.find((a) => a === input.aspect) ?? "16:9";
  const size = sizeLong(input.totalSeconds, model);
  if (!size.ok) return { ok: false, status: 400, code: "invalid", error: size.error };
  const plan = await planScenes(idea, size.count, size.perScene);
  const now = Date.now();
  const scenes: Scene[] = plan.scenes.map((s) => ({ id: newSceneId(), prompt: s.prompt, seconds: size.perScene, status: "pending", tries: 0 }));
  const project: LongVideo = {
    id: newLongId(), title: clean(input.title, 80) || idea.slice(0, 50), idea, style: plan.style, aspect, model, status: "draft", scenes,
    estimate: ws ? scenes.length * priceFor("video") : 0, planner: plan.planner, createdAt: now, updatedAt: now,
  };
  addLong(project);
  return { ok: true, project };
}

export const MAX_IMAGE_SCENES = 20;
const DEFAULT_MOTION = "Gentle natural movement with a slow camera push-in";

/**
 * Image to video: one clip per picture the person added. `join: true` makes one video from all of them; `join: false` keeps a separate video for each. One picture
 * is always a single video. Nothing is planned, so it can be started straight away (the caller does that). The pictures are checked against the ones this workspace added.
 */
export function createFromImages(ws: WorkspaceId, input: { images?: unknown; prompt?: unknown; seconds?: unknown; model?: unknown; join?: unknown; aspect?: unknown; title?: unknown }, env: Record<string, string | undefined> = process.env): Made {
  if (!kieConfigured(env)) return { ok: false, status: 503, code: "config", error: "AI video making is not set up yet. Ask your admin." };
  const model = typeof input.model === "string" && input.model.trim() ? input.model.trim() : KIE_I2V_MODEL;
  const info = KIE_I2V_MODELS.find((m) => m.id === model);
  if (!info) return { ok: false, status: 400, code: "invalid", error: "That model is not available." };
  const seconds = input.seconds === undefined ? info.durations[0] : Number(input.seconds);
  if (!info.durations.includes(seconds)) return { ok: false, status: 400, code: "invalid", error: `Choose ${info.durations.join(" or ")} seconds for each picture.` };
  const list = Array.isArray(input.images) ? (input.images as { ref?: unknown; prompt?: unknown }[]) : [];
  if (list.length < 1) return { ok: false, status: 400, code: "invalid", error: "Add at least one picture." };
  if (list.length > MAX_IMAGE_SCENES) return { ok: false, status: 400, code: "invalid", error: `Use at most ${MAX_IMAGE_SCENES} pictures at a time.` };
  const common = clean(input.prompt, 600);
  const scenes: Scene[] = [];
  for (const it of list) {
    if (!getImage(it?.ref)) return { ok: false, status: 400, code: "invalid", error: "One of the pictures is missing or has expired. Add it again." };
    const prompt = clean(it.prompt, 600) || common || DEFAULT_MOTION;
    scenes.push({ id: newSceneId(), prompt, seconds, status: "pending", tries: 0, imageRef: it.ref as string });
  }
  const aspect = ASPECTS.find((a) => a === input.aspect) ?? "16:9";
  const now = Date.now();
  const project: LongVideo = {
    id: newLongId(), title: clean(input.title, 80) || (scenes.length === 1 ? "Picture to video" : `${scenes.length} pictures to video`), idea: common, style: "", aspect, model, status: "draft", scenes,
    estimate: ws ? scenes.length * priceFor("video") : 0, planner: "builtin", source: "images", join: scenes.length > 1 && input.join !== false, createdAt: now, updatedAt: now,
  };
  addLong(project);
  return { ok: true, project };
}

/** Changes a draft's scene texts (and the shared style). Only a draft can be edited: later the clips have been asked for. */
export function editDraft(id: string, edits: { style?: unknown; scenes?: unknown }): Made {
  const p = getLong(id);
  if (!p) return { ok: false, status: 404, code: "not_found", error: "That video was not found." };
  if (p.status !== "draft") return { ok: false, status: 409, code: "state", error: "The scenes can only be changed before the video is started." };
  const list = Array.isArray(edits.scenes) ? (edits.scenes as { id?: unknown; prompt?: unknown }[]) : [];
  const saved = mutateLong(id, (q) => {
    const style = clean(edits.style, 300);
    if (style) q.style = style;
    for (const e of list) {
      const prompt = clean(e.prompt, 600);
      const s = q.scenes.find((x) => x.id === e.id);
      if (s && prompt.length >= 3) s.prompt = prompt;
    }
  });
  return saved ? { ok: true, project: saved } : { ok: false, status: 404, code: "not_found", error: "That video was not found." };
}

/** Starts a draft, or starts again a video that stopped because some scenes failed or it was cancelled. The balance must cover every scene still to make. */
export function startLong(ws: WorkspaceId, id: string): Made {
  const p = getLong(id);
  if (!p) return { ok: false, status: 404, code: "not_found", error: "That video was not found." };
  if (p.status === "running" || p.status === "joining") return { ok: true, project: p };
  if (p.status === "done") return { ok: false, status: 409, code: "state", error: "This video is finished." };
  const remaining = p.scenes.filter((s) => s.status !== "done").length;
  const have = creditsFor(ws, "ai-video-clip").credits;
  const needed = ws ? remaining * priceFor("video") : 0;
  if (have !== null && have < needed) return { ok: false, status: 402, code: "credits", error: `Not enough Build Credits (${have} left, ${needed} needed for ${remaining} scenes). Ask your admin to top up, or make a shorter video.` };
  const saved = mutateLong(id, (q) => {
    q.status = "running";
    delete q.error;
    for (const s of q.scenes) if (s.status === "failed") { s.status = "pending"; s.tries = 0; delete s.error; }
  });
  return saved ? { ok: true, project: saved } : { ok: false, status: 404, code: "not_found", error: "That video was not found." };
}

/** Stops asking for new clips. Clips already being made finish (and are kept). */
export function cancelLong(id: string): Made {
  const p = getLong(id);
  if (!p) return { ok: false, status: 404, code: "not_found", error: "That video was not found." };
  if (p.status === "done" || p.status === "joining") return { ok: false, status: 409, code: "state", error: "It is already finished or being joined." };
  const saved = mutateLong(id, (q) => { q.status = "cancelled"; });
  return saved ? { ok: true, project: saved } : { ok: false, status: 404, code: "not_found", error: "That video was not found." };
}

const advancing = new Set<string>(); // one look at a time per project: two open tabs must not start the same scene twice
const joining = new Set<string>();

type Update = { scenes: Map<string, Partial<Scene>>; fail?: string };

/** Looks at the running scene clips, starts the next ones, and begins the join when all are made. Returns the project as it is after. */
export async function advanceLong(ws: WorkspaceId, id: string, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, now = Date.now()): Promise<LongVideo | null> {
  const p0 = getLong(id);
  if (!p0) return null;
  if (p0.status === "joining") { if (!joining.has(id) && now - (p0.joinStartedAt ?? 0) > JOIN_STALE_MS) void runJoin(ws, id); return getLong(id); }
  if (p0.status !== "running" || advancing.has(id)) return p0;
  advancing.add(id);
  try {
    const upd: Update = { scenes: new Map() };
    const set = (sid: string, patch: Partial<Scene>) => upd.scenes.set(sid, { ...(upd.scenes.get(sid) ?? {}), ...patch });
    let running = 0;
    for (const s of p0.scenes) {
      if (s.status !== "running" || !s.jobId) continue;
      const job = await advanceJob(ws, s.jobId, fetcher, env, now);
      if (!job) { set(s.id, { status: "failed", error: "The clip was lost." }); continue; }
      if (job.status === "done" && job.url) { set(s.id, { status: "done", url: job.url }); removeJob(job.id); } // the clip is kept on the scene; the job record is not needed any more
      else if (job.status === "failed") set(s.id, s.tries < MAX_TRIES ? { status: "pending", error: job.error } : { status: "failed", error: job.error });
      else running++;
    }
    for (const s of p0.scenes) {
      if (running >= LONG_CONCURRENCY || upd.fail) break;
      const now0 = { ...s, ...(upd.scenes.get(s.id) ?? {}) };
      if (now0.status !== "pending") continue;
      const r = await startJob(ws, { kind: "video", prompt: [p0.style, s.prompt].filter(Boolean).join(". "), model: p0.model, aspect: p0.aspect, seconds: s.seconds, ...(s.imageRef ? { imageRef: s.imageRef } : {}) }, fetcher, env, { hidden: true });
      if (r.ok) { set(s.id, { status: "running", jobId: r.job.id, tries: s.tries + 1, error: undefined }); running++; continue; }
      if (r.code === "busy") break; // other clips are being made: ask again next time
      if (r.code === "credits" || r.code === "config") { upd.fail = r.error; break; }
      set(s.id, { status: "failed", error: r.error, tries: s.tries + 1 });
    }
    const after = mutateLong(id, (q) => {
      // Clips asked for or finished are always recorded (also when cancelled meanwhile, so paid clips are not lost); only a running project changes status.
      for (const s of q.scenes) { const u = upd.scenes.get(s.id); if (u) { Object.assign(s, u); if (u.error === undefined && "error" in u) delete s.error; } }
      if (q.status !== "running") return;
      if (upd.fail) { q.status = "failed"; q.error = upd.fail; return; }
      if (q.scenes.every((s) => s.status === "done")) {
        if (q.join === false) { q.status = "done"; q.durationSec = q.scenes.reduce((a, x) => a + x.seconds, 0); delete q.error; return; } // separate videos: nothing to join
        q.status = "joining"; q.joinStartedAt = now; delete q.error; return;
      }
      if (!q.scenes.some((s) => s.status === "pending" || s.status === "running")) {
        const n = q.scenes.filter((s) => s.status === "failed").length;
        q.status = "failed"; q.error = `${n} scene${n === 1 ? "" : "s"} could not be made. Press Retry to try them again.`;
      }
    });
    if (after?.status === "joining" && !joining.has(id)) void runJoin(ws, id);
    return after ?? getLong(id);
  } finally {
    advancing.delete(id);
  }
}

/** Joins the finished clips and saves the video. Runs in the background; the project says "joining" until it is done or failed. */
export async function runJoin(ws: WorkspaceId, id: string): Promise<void> {
  if (joining.has(id)) return;
  joining.add(id);
  try {
    const p = getLong(id);
    if (!p) return;
    const files: string[] = [];
    for (const s of p.scenes) {
      const url = s.url;
      if (!url) throw new Error("A scene's clip is missing, so the video could not be joined. Press Retry.");
      files.push(await localFileOf(url));
    }
    const out = await joinClips(files, p.aspect);
    const name = newStoredName("mp4");
    await saveUploadBytes(name, out.bytes, "video/mp4");
    recordUploadOwner(name, ws);
    mutateLong(id, (q) => { q.status = "done"; q.url = `/api/uploads/${name}`; q.durationSec = out.durationSec; delete q.error; });
  } catch (e) {
    const why = e instanceof Error ? e.message : "The clips could not be joined.";
    mutateLong(id, (q) => {
      q.status = "failed"; q.error = `${why.slice(0, 200)} Press Retry.`;
      // Make the scenes whose clip file is missing be asked for again; the others are kept.
      for (const s of q.scenes) if (!s.url) { s.status = "failed"; s.error = "The clip is missing."; }
    });
  } finally {
    joining.delete(id);
  }
}
