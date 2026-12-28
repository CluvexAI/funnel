// Character ID jobs: the character sheet, a scene picture, a new angle and a talking-head clip. They are ordinary Quick Studio jobs (jobs.ts, advanced by run.ts) that
// also carry `characterId` and `step`. This file checks the input, copies the references to Kie AI, charges, and creates the task. The browser can only name a character
// and a finished picture of this workspace; it never sends a web address, a model id or a price.

import { kieConfigured, kieCreate, lastKieError } from "@/lib/ai-images/kie";
import { KIE_CHARACTER_VIDEO, KIE_EDIT_MODEL, KIE_TTS_MODEL, KIE_VOICES, KLING_MAX_SECONDS, KLING_MIN_SECONDS, MAX_VOICE_LINE, kieEditInput, kieSpeechInput, klingVideoInput } from "@/lib/ai-images/kie-models";
import { charge, priceOf, refund } from "@/lib/credits/store";
import { startingCreditsOf } from "@/lib/credits/meter";
import type { WorkspaceId } from "@/lib/workspace";
import { addJob, getJob, listJobs, newJobId, type QuickJob } from "../quick/jobs";
import { kieUrlForUpload, referenceError } from "./reference";
import { SHEET_PROMPT, anglePrompt, speechPrompt, ANGLE_PRESETS, maxWords } from "./prompts";
import { getCharacter, updateCharacter, type Character } from "./store";
import { getImage } from "../quick/images";

export type CharacterStep = "sheet" | "scene" | "angle" | "clip" | "voiced";
export const CHARACTER_STEPS: CharacterStep[] = ["sheet", "scene", "angle", "clip", "voiced"];
export const SHEET_ACTION = "ai-video-character-sheet";
const SCENE_ASPECTS = ["9:16", "16:9", "1:1", "3:4", "4:3"];
const MAX_PROMPT = 2000;

export type CharacterStart = { kind?: unknown; characterId?: unknown; step?: unknown; prompt?: unknown; aspect?: unknown; seconds?: unknown; sourceJobId?: unknown; endJobId?: unknown; line?: unknown; gestures?: unknown; sound?: unknown; angle?: unknown; mode?: unknown; voice?: unknown; productRefs?: unknown };
export type CharacterResult = { ok: true; job: QuickJob } | { ok: false; status: 400 | 402 | 409 | 502 | 503; code: "invalid" | "credits" | "busy" | "kie" | "config"; error: string };
const bad = (error: string, status: 400 | 409 = 400, code: "invalid" | "busy" = "invalid"): CharacterResult => ({ ok: false, status, code, error });

export const isCharacterStart = (i: { characterId?: unknown; step?: unknown }): boolean => typeof i.characterId === "string" && i.characterId !== "" || CHARACTER_STEPS.includes(i.step as CharacterStep);

export const VOICE_ACTION = "ai-video-voice-clip";
const priceKey = (step: CharacterStep) => (step === "sheet" ? SHEET_ACTION : step === "clip" ? "ai-video-clip" : step === "voiced" ? VOICE_ACTION : "ai-video-image");
export const characterPrices = (): { sheet: number; image: number; clip: number; voiced: number } => ({ sheet: priceOf(SHEET_ACTION), image: priceOf("ai-video-image"), clip: priceOf("ai-video-clip"), voiced: priceOf(VOICE_ACTION) });

/** A finished picture job of this workspace (and of this character), or null. */
function pictureJob(id: unknown, characterId: string): QuickJob | null {
  const j = typeof id === "string" ? getJob(id) : null;
  return j && j.kind === "image" && j.status === "done" && j.url?.startsWith("/api/uploads/") && j.characterId === characterId ? j : null;
}

export async function startCharacterJob(ws: WorkspaceId, input: CharacterStart, fetcher: typeof fetch = fetch, env: Record<string, string | undefined> = process.env, opts: { hidden?: boolean } = {}): Promise<CharacterResult> {
  if (!kieConfigured(env)) return { ok: false, status: 503, code: "config", error: "AI image and video making is not set up yet. Ask your admin." };
  const step = CHARACTER_STEPS.find((s) => s === input.step);
  if (!step) return bad("Choose what to make with the character.");
  const ch: Character | null = getCharacter(input.characterId);
  if (!ch) return bad("Choose a character.");
  if (step !== "sheet" && (ch.status !== "ready" || !ch.sheetUpload)) return bad("Make this character's sheet first.");
  if (step === "sheet" && ch.status === "making") return bad("The sheet for this character is already being made.", 409, "busy");
  const key = env.KIE_API_KEY ?? "";
  const kind = step === "clip" || step === "voiced" ? "video" : "image";
  const sheetName = (s: string | undefined) => s;
  /** Kie addresses of the main photo and the extra photos (a photo that cannot be copied is skipped; the main one must work). */
  const photoUrls = async (): Promise<string[]> => {
    const main = await kieUrlForUpload(ws, ch.photoUpload, key, fetcher);
    if (!main) return [];
    const extra = await Promise.all((ch.extraPhotos ?? []).map((u) => kieUrlForUpload(ws, u, key, fetcher)));
    return [main, ...extra.filter((x): x is string => !!x)];
  };

  // 1. What to make (checked), 2. the pictures it is made from (this workspace's own files, copied to Kie now).
  let voicePic: string | undefined;
  let model: string, aspect: string, prompt: string, seconds: number | undefined, build: () => Promise<Record<string, unknown> | string>;
  if (step === "sheet") {
    model = KIE_EDIT_MODEL; aspect = "16:9"; prompt = ch.hairNote ? `${SHEET_PROMPT} Hair: ${ch.hairNote}.` : SHEET_PROMPT;
    build = async () => { const u = await photoUrls(); return u.length ? kieEditInput(prompt, u, aspect) : referenceError(); };
  } else if (step === "scene") {
    const p = typeof input.prompt === "string" ? input.prompt.replace(/\s+/g, " ").trim() : "";
    if (p.length < 3) return bad("Describe the scene.");
    if (p.length > MAX_PROMPT) return bad(`Keep the description under ${MAX_PROMPT} characters.`);
    model = KIE_EDIT_MODEL; prompt = p; aspect = SCENE_ASPECTS.includes(String(input.aspect)) ? String(input.aspect) : "9:16";
    build = async () => {
      // The creator holding a product: the product photos (references this workspace added) go last, so the character's face stays first.
      const product = (Array.isArray(input.productRefs) ? input.productRefs : []).slice(0, 3).map((r) => getImage(r)?.url).filter((u): u is string => !!u);
      const refs = [await kieUrlForUpload(ws, sheetName(ch.sheetUpload)!, key, fetcher), ...(await photoUrls()), ...product];
      return refs[0] ? kieEditInput(prompt, refs.filter((x): x is string => !!x), aspect) : referenceError();
    };
  } else if (step === "angle") {
    const src = pictureJob(input.sourceJobId, ch.id);
    if (!src) return bad("Choose one of this character's finished pictures.");
    const extra = typeof input.prompt === "string" ? input.prompt.replace(/\s+/g, " ").trim().slice(0, 400) : "";
    const angle = ANGLE_PRESETS.some((a) => a.key === input.angle) ? String(input.angle) : ANGLE_PRESETS[0].key;
    model = KIE_EDIT_MODEL; prompt = anglePrompt(angle, extra); aspect = src.aspect;
    build = async () => {
      const refs = [await kieUrlForUpload(ws, src.url!, key, fetcher), await kieUrlForUpload(ws, sheetName(ch.sheetUpload)!, key, fetcher)];
      return refs[0] ? kieEditInput(prompt, refs.filter((x): x is string => !!x), src.aspect) : referenceError();
    };
  } else if (step === "voiced") {
    // The line is spoken in a chosen preset voice (Kie has no voice cloning), then the picture is lip-synced to it; see voice.ts for the second half.
    const src = pictureJob(input.sourceJobId, ch.id);
    if (!src) return bad("Choose one of this character's finished pictures to animate.");
    const line = typeof input.line === "string" ? input.line.replace(/\s+/g, " ").trim() : "";
    if (line.length < 3) return bad("Type what the character says.");
    if (line.length > MAX_VOICE_LINE) return bad(`Keep the line under ${MAX_VOICE_LINE} characters.`);
    const voice = KIE_VOICES.find((v) => v.id === input.voice);
    if (!voice) return bad("Choose a voice.");
    model = KIE_TTS_MODEL; prompt = line; aspect = src.aspect; voicePic = src.url;
    build = async () => kieSpeechInput(line, voice.id);
  } else {
    const src = pictureJob(input.sourceJobId, ch.id);
    if (!src) return bad("Choose one of this character's finished pictures to animate.");
    const end = input.endJobId ? pictureJob(input.endJobId, ch.id) : null;
    if (input.endJobId && !end) return bad("The last-frame picture is missing. Choose one of this character's finished pictures.");
    const n = Number(input.seconds);
    seconds = Number.isFinite(n) ? Math.round(Math.min(KLING_MAX_SECONDS, Math.max(KLING_MIN_SECONDS, n))) : 6;
    const sound = input.sound !== false;
    const line = typeof input.line === "string" ? input.line.trim() : "";
    const free = typeof input.prompt === "string" ? input.prompt.replace(/\s+/g, " ").trim() : "";
    if (sound && line) {
      if (line.length > 600) return bad("Keep the line under 600 characters.");
      const sp = speechPrompt(line, ch.gender, Array.isArray(input.gestures) ? input.gestures.map(String) : [], seconds);
      if (sp.tooLong) return bad(`That line is too long for ${seconds} seconds (about ${maxWords(seconds)} words at most). Shorten it or choose a longer clip.`);
      prompt = sp.prompt;
    } else if (free.length >= 3) prompt = free.slice(0, 1500);
    else return bad("Type what the character says, or describe the movement.");
    model = KIE_CHARACTER_VIDEO; aspect = src.aspect;
    const mode = typeof input.mode === "string" ? input.mode : "std";
    build = async () => {
      const a = await kieUrlForUpload(ws, src.url!, key, fetcher);
      const b = end ? await kieUrlForUpload(ws, end.url!, key, fetcher) : undefined;
      return a && (!end || b) ? klingVideoInput({ prompt, startUrl: a, endUrl: b ?? undefined, seconds: seconds!, sound, mode, aspect }) : referenceError();
    };
  }

  const action = priceKey(step);
  const id = newJobId();
  const credits = ws ? priceOf(action) : 0;
  const creditKey = ws ? `${action}:${id}` : null;
  if (ws && creditKey) {
    const paid = charge(ws, action, creditKey, { startingCredits: startingCreditsOf(ws), credits });
    if (!paid.ok) return { ok: false, status: 402, code: "credits", error: `Not enough Build Credits (${paid.balance} left, ${paid.needed} needed). Ask your admin to top up.` };
  }
  const undo = () => { if (ws && creditKey) refund(ws, creditKey); };
  const made = await build();
  if (typeof made === "string") { undo(); return { ok: false, status: 502, code: "kie", error: made }; }
  const taskId = await kieCreate(key, model, made, fetcher);
  if (!taskId) { const why = lastKieError(); undo(); return { ok: false, status: 502, code: "kie", error: why || "The image and video service did not accept the request." }; }
  const now = Date.now();
  const job: QuickJob = { id, kind, prompt, model, aspect, ...(seconds ? { seconds } : {}), status: "running", taskId, creditKey, credits, characterId: ch.id, step, ...(voicePic ? { phase: "speech" as const, voicePic } : {}), ...(opts.hidden ? { hidden: true } : {}), createdAt: now, updatedAt: now };
  addJob(job);
  if (step === "sheet") updateCharacter(ch.id, { status: "making", sheetJobId: id, error: undefined });
  return { ok: true, job };
}

/** Called by advanceJob when a character job ends: a finished sheet makes the character ready; a failed one puts it back. */
export function onCharacterJobEnd(job: QuickJob, result: { ok: true; url: string } | { ok: false; error: string }): void {
  if (!job.characterId || job.step !== "sheet") return;
  const ch = getCharacter(job.characterId);
  if (!ch || ch.sheetJobId !== job.id) return;
  if (result.ok) updateCharacter(ch.id, { status: "ready", sheetUpload: result.url, error: undefined });
  else updateCharacter(ch.id, { status: ch.sheetUpload ? "ready" : "failed", error: result.error.slice(0, 300) });
}

/** Whether a running job still uses this character (so it cannot be deleted yet). */
export const characterBusy = (characterId: string): boolean => listJobs().some((j) => j.characterId === characterId && j.status === "running");
