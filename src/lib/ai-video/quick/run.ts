// Quick Studio: start a Kie AI job (validate, charge Build Credits, create the task) and move it forward (check the task, save the result, refund a failure).
// Server only. The Kie key and task ids never leave here.

import { kieCheck, kieConfigured, kieCreate, kieDownload, lastKieError } from "@/lib/ai-images/kie";
import { KIE_I2V_MODELS, KIE_IMAGE_MODEL, KIE_IMAGE_MODELS, KIE_VIDEO_MODEL, KIE_VIDEO_MODELS, kieI2vInput, kieImageInput, kieModelOptions, kieVideoInput, type KieImageAspect, type KieVideoAspect } from "@/lib/ai-images/kie-models";
import { charge, priceOf, refund } from "@/lib/credits/store";
import { startingCreditsOf } from "@/lib/credits/meter";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { newStoredName } from "@/lib/uploads/rules";
import { saveUploadBytes } from "@/lib/uploads/storage";
import type { WorkspaceId } from "@/lib/workspace";
import { getImage } from "./images";
import { isCharacterStart, onCharacterJobEnd, startCharacterJob, type CharacterStart } from "../characters/run";
import { continueVoiced } from "../characters/voice";
import { KIE_AVATAR_MODEL } from "@/lib/ai-images/kie-models";
import { addJob, countRunning, getJob, newJobId, updateJob, type JobKind, type QuickJob } from "./jobs";

export const MAX_PROMPT = 2000;
export const MAX_RUNNING = 4;
/** A job that Kie has not finished by then is given up on (and refunded). */
export const GIVE_UP_MS: Record<JobKind, number> = { image: 10 * 60_000, video: 25 * 60_000 };

const IMAGE_ASPECTS: KieImageAspect[] = ["1:1", "16:9", "9:16", "3:2", "2:3"];
const VIDEO_ASPECTS: KieVideoAspect[] = ["16:9", "9:16", "1:1"];
const ACTION: Record<JobKind, string> = { image: "ai-video-image", video: "ai-video-clip" };

export type StartInput = { kind?: unknown; prompt?: unknown; model?: unknown; aspect?: unknown; seconds?: unknown; imageRef?: unknown } & CharacterStart;
export type StartResult = { ok: true; job: QuickJob } | { ok: false; status: 400 | 402 | 409 | 429 | 502 | 503; code: "invalid" | "credits" | "busy" | "kie" | "config"; error: string };

/** Everything the browser may choose, checked here again: only listed models, listed shapes, and lengths the model allows. */
export function cleanInput(i: StartInput): { ok: true; kind: JobKind; prompt: string; model: string; aspect: string; seconds?: number; imageUrl?: string } | { ok: false; error: string } {
  const kind = i.kind === "video" ? "video" : i.kind === "image" ? "image" : null;
  if (!kind) return { ok: false, error: "Choose image or video." };
  const prompt = typeof i.prompt === "string" ? i.prompt.replace(/\s+/g, " ").trim() : "";
  if (prompt.length < 3) return { ok: false, error: "Describe what you want to make." };
  if (prompt.length > MAX_PROMPT) return { ok: false, error: `Keep the description under ${MAX_PROMPT} characters.` };
  // A picture-to-video model: it needs one picture this workspace added, and the clip follows that picture.
  const i2v = kind === "video" ? KIE_I2V_MODELS.find((m) => m.id === i.model) : undefined;
  if (i2v) {
    const img = getImage(i.imageRef);
    if (!img) return { ok: false, error: "The picture is missing or has expired. Add it again." };
    const n2 = Number(i.seconds);
    const seconds2 = i2v.durations.includes(n2) ? n2 : i2v.durations[0];
    return { ok: true, kind, prompt, model: i2v.id, aspect: typeof i.aspect === "string" && VIDEO_ASPECTS.includes(i.aspect as KieVideoAspect) ? i.aspect : "16:9", seconds: seconds2, imageUrl: img.url };
  }
  const list = kind === "image" ? KIE_IMAGE_MODELS : KIE_VIDEO_MODELS;
  const model = typeof i.model === "string" && i.model.trim() ? i.model.trim() : kind === "image" ? KIE_IMAGE_MODEL : KIE_VIDEO_MODEL;
  if (!list.some((m) => m.id === model)) return { ok: false, error: "That model is not available." };
  const allowed: string[] = kind === "image" ? IMAGE_ASPECTS : VIDEO_ASPECTS;
  const aspect = typeof i.aspect === "string" && allowed.includes(i.aspect) ? i.aspect : kind === "image" ? "1:1" : "16:9";
  if (kind === "image") return { ok: true, kind, prompt, model, aspect };
  const n = Number(i.seconds);
  const seconds = Number.isFinite(n) ? Math.round(Math.min(30, Math.max(2, n))) : 5;
  return { ok: true, kind, prompt, model, aspect, seconds };
}

export function priceFor(kind: JobKind): number { return priceOf(ACTION[kind]); }

export async function startJob(ws: WorkspaceId, input: StartInput, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, opts: { hidden?: boolean } = {}): Promise<StartResult> {
  if (!kieConfigured(env)) return { ok: false, status: 503, code: "config", error: "AI image and video making is not set up yet. Ask your admin." };
  if (isCharacterStart(input)) {
    if (countRunning() >= MAX_RUNNING) return { ok: false, status: 429, code: "busy", error: `You already have ${MAX_RUNNING} items being made. Wait for one to finish.` };
    return startCharacterJob(ws, input, fetcher, env, opts);
  }
  const c = cleanInput(input);
  if (!c.ok) return { ok: false, status: 400, code: "invalid", error: c.error };
  if (countRunning() >= MAX_RUNNING) return { ok: false, status: 429, code: "busy", error: `You already have ${MAX_RUNNING} items being made. Wait for one to finish.` };

  const id = newJobId();
  const credits = ws ? priceFor(c.kind) : 0;
  const creditKey = ws ? `${ACTION[c.kind]}:${id}` : null;
  if (ws && creditKey) {
    const paid = charge(ws, ACTION[c.kind], creditKey, { startingCredits: startingCreditsOf(ws), credits });
    if (!paid.ok) return { ok: false, status: 402, code: "credits", error: `Not enough Build Credits (${paid.balance} left, ${paid.needed} needed). Ask your admin to top up.` };
  }
  const input2 = c.kind === "image" ? kieImageInput(c.model, c.prompt, c.aspect as KieImageAspect) : c.imageUrl ? kieI2vInput(c.model, c.prompt, c.imageUrl, c.seconds ?? 5) : kieVideoInput(c.model, c.prompt, c.aspect as KieVideoAspect, c.seconds ?? 5);
  const taskId = await kieCreate(env.KIE_API_KEY ?? "", c.model, input2, fetcher);
  if (!taskId) {
    const why = lastKieError();
    if (ws && creditKey) refund(ws, creditKey);
    return { ok: false, status: 502, code: "kie", error: why || "The image and video service did not accept the request." };
  }
  const now = Date.now();
  const job: QuickJob = { id, kind: c.kind, prompt: c.prompt, model: c.model, aspect: c.aspect, ...(c.seconds ? { seconds: c.seconds } : {}), status: "running", taskId, creditKey, credits, ...(opts.hidden ? { hidden: true } : {}), createdAt: now, updatedAt: now };
  addJob(job);
  return { ok: true, job };
}

const busy = new Set<string>(); // jobs being advanced right now: two tabs asking at once must not save the result twice

function giveUp(job: QuickJob, error: string, ws: WorkspaceId): QuickJob {
  if (ws && job.creditKey) refund(ws, job.creditKey);
  onCharacterJobEnd(job, { ok: false, error });
  return updateJob(job.id, { status: "failed", error }) ?? { ...job, status: "failed", error };
}

/** Looks at the job's Kie task once. Running -> done (result saved) or failed (credits refunded); anything else is returned as it is. */
export async function advanceJob(ws: WorkspaceId, id: string, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, now = Date.now()): Promise<QuickJob | null> {
  const job = getJob(id);
  if (!job || job.status !== "running" || busy.has(id)) return job;
  busy.add(id);
  try {
    const key = env.KIE_API_KEY ?? "";
    const r = await kieCheck(key, job.taskId, fetcher);
    if (r.state === "pending") return now - job.createdAt > GIVE_UP_MS[job.kind] ? giveUp(job, "Kie AI did not finish in time. Your credits were returned.", ws) : job;
    if (r.state === "error") {
      // Could not ask just now (network, rate limit): the task may be fine, so keep waiting until the give-up time.
      return now - job.createdAt > GIVE_UP_MS[job.kind] ? giveUp(job, `${r.error} Your credits were returned.`, ws) : job;
    }
    if (r.state === "failed") return giveUp(job, `${r.error} Your credits were returned.`, ws);
    if (job.phase === "speech") {
      // A voiced clip: the line is spoken; now the picture is lip-synced to it. Still one job, one charge.
      const next = await continueVoiced(ws, job, r.url, key, fetcher);
      if (!next.ok) return giveUp(job, `${next.error} Your credits were returned.`, ws);
      return updateJob(id, { taskId: next.taskId, phase: "video", model: KIE_AVATAR_MODEL }) ?? job;
    }
    const media = await kieDownload(r.url, job.kind, fetcher);
    if (!media) return now - job.createdAt > GIVE_UP_MS[job.kind] ? giveUp(job, `${lastKieError()} Your credits were returned.`, ws) : job; // try the download again next time
    const ext = media.mime.includes("png") ? "png" : media.mime.includes("webp") ? "webp" : media.mime.includes("jpeg") || media.mime.includes("jpg") ? "jpg" : job.kind === "image" ? "png" : media.mime.includes("webm") ? "webm" : "mp4";
    const name = newStoredName(ext);
    await saveUploadBytes(name, media.bytes, media.mime);
    recordUploadOwner(name, ws);
    onCharacterJobEnd(job, { ok: true, url: `/api/uploads/${name}` });
    return updateJob(id, { status: "done", url: `/api/uploads/${name}`, mime: media.mime }) ?? job;
  } catch {
    return job;
  } finally {
    busy.delete(id);
  }
}
