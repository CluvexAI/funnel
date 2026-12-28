// AI Meeting: a persona's character sheet, like a Soul ID character. From the persona's face photo, Kie AI draws one reference sheet of the SAME person:
// front, three-quarter, profile and back views in a row, and a second row of expressions (neutral, smile, talking, surprised, serious), on a plain background,
// same face, hair and clothes in every pose. The sheet is saved with the persona, so the owner has one consistent look to design the avatar and the face video from.
// Needs KIE_API_KEY. One job per persona at a time; each run uses Kie credits. Jobs live in memory; the finished sheet is saved as the persona's "sheet" picture.

import { randomUUID } from "node:crypto";
import { kieConfigured, kieDownload, kieTask, kieUpload, lastKieError } from "@/lib/ai-images/kie";
import { currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { saveMedia } from "./media";
import { setPersonaMedia } from "./store";

type F = typeof fetch;

/** Kie's image-edit model: it takes the photo as a reference and keeps the person's face. Another model can be set with KIE_CHARACTER_MODEL. */
export const SHEET_MODEL = "google/nano-banana-edit";
const MAX_WAIT_MS = 4 * 60_000;

export const sheetModel = (env: Record<string, string | undefined> = process.env): string => env.KIE_CHARACTER_MODEL?.trim() || SHEET_MODEL;
export const sheetConfigured = (): boolean => kieConfigured();

/** What to draw. The person comes only from the reference photo: the text never describes a face, so the likeness is not invented. */
export function sheetPrompt(opts: { role?: string } = {}): string {
  const who = opts.role?.trim() ? ` (${opts.role.trim().slice(0, 60)})` : "";
  return [
    `A professional character reference sheet of the exact same person as in the reference photo${who}, on one wide image with a plain light grey studio background and soft even lighting.`,
    "Top row, a full turnaround of the head and shoulders: front view, three-quarter view facing left, three-quarter view facing right, left profile, right profile, and back of the head.",
    "Bottom row, six facial expressions of the same person facing the camera: neutral, gentle smile, big smile, talking with the mouth open, surprised, serious.",
    "The same face, skin tone, hair, facial hair, glasses, jewellery and clothes in every pose, exactly like the reference photo. Realistic photograph quality, sharp focus, consistent scale.",
    "No text, no labels, no watermark, no extra people.",
  ].join(" ");
}

/** The input Kie's edit model takes: the prompt and the public address of the reference photo. */
export const sheetInput = (prompt: string, photoUrl: string): Record<string, unknown> => ({ prompt, image_urls: [photoUrl], output_format: "png", aspect_ratio: "16:9" });

export type SheetJob = { personaId: string; status: "working" | "done" | "failed"; step: string; error?: string; startedAt: number };
const g = globalThis as unknown as { __aiSheetJobs?: Map<string, SheetJob> };
const jobs = (): Map<string, SheetJob> => (g.__aiSheetJobs ??= new Map());
const prune = (): void => { const cutoff = Date.now() - 60 * 60_000; for (const [k, j] of jobs()) if (j.startedAt < cutoff) jobs().delete(k); };

export function sheetJob(jobId: string, personaId: string): SheetJob | null {
  const j = jobs().get(jobId);
  return j && j.personaId === personaId ? j : null;
}

async function run(id: string, p: { id: string; name: string; role?: string }, photo: { bytes: Buffer; mime: string }, key: string, f: F): Promise<void> {
  const job = jobs().get(id);
  if (!job) return;
  const step = (s: string) => { job.step = s; };
  try {
    step("Uploading the photo");
    const url = await kieUpload(photo.bytes, photo.mime, `face.${photo.mime.includes("png") ? "png" : photo.mime.includes("webp") ? "webp" : "jpg"}`, key, f);
    if (!url) throw new Error(lastKieError() || "Kie AI did not accept the photo.");
    step("Drawing the character sheet");
    const out = await kieTask(key, sheetModel(), sheetInput(sheetPrompt({ role: p.role }), url), { pollMs: 3000, totalMs: MAX_WAIT_MS }, f);
    if (!out) throw new Error(lastKieError() || "Kie AI could not make the sheet. Try a clearer, front-facing photo.");
    step("Saving");
    const got = await kieDownload(out, "image", f);
    if (!got) throw new Error(lastKieError() || "The sheet could not be downloaded.");
    const mime = /^image\/(png|jpeg|webp)$/.test(got.mime) ? got.mime : "image/png";
    const saved = saveMedia(p.id, "sheet", got.bytes, mime);
    if (!saved) throw new Error("The sheet could not be saved.");
    const r = setPersonaMedia(p.id, "sheet", saved);
    if (!r.ok) throw new Error(r.error);
    job.status = "done"; step("Ready");
  } catch (e) {
    job.status = "failed";
    job.error = e instanceof Error ? e.message.slice(0, 200) : "The character sheet failed.";
  }
}

/** Starts a job and returns its id. The caller has already checked the persona, consent and photo. At most one job per persona at a time. */
export function startSheet(p: { id: string; name: string; role?: string }, photo: { bytes: Buffer; mime: string }, env: Record<string, string | undefined> = process.env, f: F = fetch): { ok: true; jobId: string } | { ok: false; error: string; status: number } {
  const key = (env.KIE_API_KEY ?? "").trim();
  if (!key) return { ok: false, error: "The character sheet is not set up: KIE_API_KEY is missing on the server.", status: 503 };
  prune();
  for (const j of jobs().values()) if (j.personaId === p.id && j.status === "working") return { ok: false, error: "A character sheet is already being made for this persona.", status: 409 };
  const id = randomUUID();
  jobs().set(id, { personaId: p.id, status: "working", step: "Starting", startedAt: Date.now() });
  const ws = currentWorkspace();
  void runInWorkspace(ws, () => run(id, p, photo, key, f));
  return { ok: true, jobId: id };
}

// ── Avatar postures: the same person in a relaxed base, five body gestures, a smile and an open mouth, for the live meeting avatar ──────────────────
import { POSES, poseMedia, posePrompt, type PoseDef, type PoseKey } from "./poses";
import { readMedia } from "./media";

export type PoseJob = { personaId: string; status: "working" | "done" | "failed"; step: string; done: number; total: number; made: PoseKey[]; error?: string; startedAt: number };
const pg = globalThis as unknown as { __aiPoseJobs?: Map<string, PoseJob> };
const poseJobs = (): Map<string, PoseJob> => (pg.__aiPoseJobs ??= new Map());

export function poseJob(jobId: string, personaId: string): PoseJob | null {
  const j = poseJobs().get(jobId);
  return j && j.personaId === personaId ? j : null;
}

/** One posture: drawn from the references (the resting picture first once it exists, so the framing matches), then saved. Returns an error text or null. */
async function makePose(def: PoseDef, p: { id: string; role?: string }, refs: string[], key: string, f: F): Promise<string | null> {
  const out = await kieTask(key, sheetModel(), { prompt: posePrompt(def, { role: p.role }), image_urls: refs, output_format: "png", aspect_ratio: "16:9" }, { pollMs: 3000, totalMs: MAX_WAIT_MS }, f);
  if (!out) return lastKieError() || "Kie AI could not make it.";
  const got = await kieDownload(out, "image", f);
  if (!got) return lastKieError() || "The picture could not be downloaded.";
  const mime = /^image\/(png|jpeg|webp)$/.test(got.mime) ? got.mime : "image/png";
  const saved = saveMedia(p.id, poseMedia(def.key), got.bytes, mime);
  if (!saved) return "The picture could not be saved.";
  const r = setPersonaMedia(p.id, poseMedia(def.key), saved);
  return r.ok ? null : r.error;
}

async function runPoses(id: string, p: { id: string; name: string; role?: string }, photo: { bytes: Buffer; mime: string }, sheet: { bytes: Buffer; mime: string } | null, key: string, f: F): Promise<void> {
  const job = poseJobs().get(id);
  if (!job) return;
  try {
    job.step = "Uploading the photo";
    const photoUrl = await kieUpload(photo.bytes, photo.mime, `face.${photo.mime.includes("png") ? "png" : photo.mime.includes("webp") ? "webp" : "jpg"}`, key, f);
    if (!photoUrl) throw new Error(lastKieError() || "Kie AI did not accept the photo.");
    const sheetUrl = sheet ? await kieUpload(sheet.bytes, sheet.mime, "sheet.png", key, f) : null; // the sheet is an extra reference for the face; fine without it
    const base = [photoUrl, ...(sheetUrl ? [sheetUrl] : [])];
    const errors: string[] = [];
    const finish = (def: PoseDef, err: string | null) => { job.done++; if (err) errors.push(`${def.label}: ${err}`); else job.made.push(def.key); };

    // The resting picture first: every other posture is drawn from it so the camera and the head stay where they are.
    const rest = POSES.find((d) => d.role === "base")!;
    job.step = `Drawing “${rest.label}”`;
    const restErr = await makePose(rest, p, base, key, f);
    finish(rest, restErr);
    if (restErr) throw new Error(`The resting picture failed, so the other postures were not made. ${restErr}`);
    const restUrl = await (async () => { const m = readMedia(p.id, poseMedia(rest.key)); return m ? kieUpload(m.bytes, m.mime, "rest.png", key, f) : null; })();
    const refs = [restUrl ?? photoUrl, photoUrl, ...(sheetUrl ? [sheetUrl] : [])];

    const rest2 = POSES.filter((d) => d.key !== rest.key);
    let next = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        const def = rest2[next++];
        if (!def) return;
        job.step = `Drawing “${def.label}” (${job.done + 1} of ${job.total})`;
        finish(def, await makePose(def, p, refs, key, f));
      }
    };
    await Promise.all([worker(), worker()]);
    job.status = "done"; job.step = errors.length ? `Ready, ${errors.length} posture${errors.length === 1 ? "" : "s"} could not be made` : "Ready";
    if (errors.length) job.error = errors.join(" · ").slice(0, 300);
  } catch (e) {
    job.status = "failed";
    job.error = e instanceof Error ? e.message.slice(0, 300) : "The avatar postures failed.";
  }
}

/** Starts the posture job and returns its id. The caller has checked the persona, consent and photo. At most one per persona at a time. */
export function startPoses(p: { id: string; name: string; role?: string }, photo: { bytes: Buffer; mime: string }, sheet: { bytes: Buffer; mime: string } | null, env: Record<string, string | undefined> = process.env, f: F = fetch): { ok: true; jobId: string } | { ok: false; error: string; status: number } {
  const key = (env.KIE_API_KEY ?? "").trim();
  if (!key) return { ok: false, error: "The avatar postures are not set up: KIE_API_KEY is missing on the server.", status: 503 };
  for (const [k, j] of poseJobs()) { if (Date.now() - j.startedAt > 60 * 60_000) poseJobs().delete(k); }
  for (const j of poseJobs().values()) if (j.personaId === p.id && j.status === "working") return { ok: false, error: "The avatar postures are already being made for this persona.", status: 409 };
  const id = randomUUID();
  poseJobs().set(id, { personaId: p.id, status: "working", step: "Starting", done: 0, total: POSES.length, made: [], startedAt: Date.now() });
  const ws = currentWorkspace();
  void runInWorkspace(ws, () => runPoses(id, p, photo, sheet, key, f));
  return { ok: true, jobId: id };
}
