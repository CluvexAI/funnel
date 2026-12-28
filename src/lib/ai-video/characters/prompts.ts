// The prompt-book for Character ID: the character sheet, the talking-head scene, the side angle and the spoken line. Pure text, no server imports, so the screen
// and the tests can use it too. Nothing here describes a real person's face: the reference pictures do that, the words only say what to keep and what to change.

import type { Gender } from "./store";

export const SHEET_PROMPT =
  "Create a character sheet of the exact same person as in the reference photo. Plain white background, even soft studio light, no shadows on the background. " +
  "Top row: four head shots of the same person, evenly spaced: front view, left profile, right profile, and the back of the head. " +
  "Bottom row: three full-body shots of the same person, evenly spaced, head to feet, standing relaxed: front view, side view, and back view. " +
  "Keep the face, skin, hairstyle, hair colour and the outfit identical in every view; keep the proportions consistent between the head shots and the full-body shots. " +
  "A flat, neutral expression. No text, no labels, no logos, no watermarks, no other people.";

export const subjectOf = (g?: Gender): string => (g === "male" ? "man" : g === "female" ? "woman" : "person");

export interface ScenePreset { key: string; label: string; text: string }
/** Editable starting points for the talking-head picture. `{{subject}}` is filled from the character; `{{idea}}` from what the person typed. */
export const SCENE_PRESETS: ScenePreset[] = [
  { key: "desk", label: "At a desk", text: "The {{subject}} from the reference sheet sits at a tidy desk facing the camera, upper body in frame, relaxed and friendly, soft window light from the left, shallow depth of field, a plain modern office behind. {{idea}}" },
  { key: "studio", label: "Podcast studio", text: "The {{subject}} from the reference sheet in a small podcast studio, a microphone in front, warm lamp light, looking straight at the camera, upper body in frame. {{idea}}" },
  { key: "outdoor", label: "Outdoors", text: "The {{subject}} from the reference sheet standing outdoors in soft daylight, facing the camera, upper body in frame, a blurred street or park behind. {{idea}}" },
  { key: "shop", label: "In the shop", text: "The {{subject}} from the reference sheet inside a clean, bright shop, facing the camera, upper body in frame, shelves softly blurred behind. {{idea}}" },
];

export function scenePrompt(preset: ScenePreset | undefined, idea: string, gender: Gender | undefined, hairNote?: string): string {
  const base = (preset ?? SCENE_PRESETS[0]).text.replace(/\{\{subject\}\}/g, subjectOf(gender)).replace(/\{\{idea\}\}/g, idea.trim());
  return [base, hairNote ? `Keep the hair exactly as in the reference: ${hairNote}.` : "Keep the hairstyle exactly as in the reference.", "Vertical 9:16 photo, natural skin, no text, no logos, no watermarks."].join(" ").replace(/\s+/g, " ").trim();
}

export interface AnglePreset { key: string; label: string; text: string }
export const ANGLE_PRESETS: AnglePreset[] = [
  { key: "side-right", label: "Side angle, camera to the right", text: "Show this exact scene from a slightly elevated side angle, the camera to the far right of the desk. Do not change the pose, the person, the outfit, the colours or the contrast." },
  { key: "side-left", label: "Side angle, camera to the left", text: "Show this exact scene from a slightly elevated side angle, the camera to the far left of the desk. Do not change the pose, the person, the outfit, the colours or the contrast." },
  { key: "close", label: "Closer", text: "Show this exact scene from closer, head and shoulders filling the frame, the camera at eye level. Do not change the person, the outfit, the colours or the contrast." },
  { key: "wide", label: "Wider", text: "Show this exact scene from further back so the whole room is visible, the camera at eye level. Do not change the person, the outfit, the colours or the contrast." },
];
export const anglePrompt = (key: string, extra = ""): string => `${(ANGLE_PRESETS.find((a) => a.key === key) ?? ANGLE_PRESETS[0]).text} ${extra}`.replace(/\s+/g, " ").trim();

export const GESTURES = ["slight nod", "small hand gesture", "eyebrows lift", "warm smile", "turns head slightly"] as const;
/** About how many words a person says per second, for a calm talk. */
export const WORDS_PER_SECOND = 2.5;
export const maxWords = (seconds: number): number => Math.max(3, Math.floor(seconds * WORDS_PER_SECOND));
export const wordCount = (s: string): number => (s.trim() ? s.trim().split(/\s+/).length : 0);

/** The clip prompt: a fixed camera, the character looking at the camera and saying the line, with a few gestures. */
export function speechPrompt(line: string, gender: Gender | undefined, gestures: string[] = [], seconds = 6): { prompt: string; words: number; tooLong: boolean } {
  const clean = line.replace(/["“”]/g, "'").replace(/\s+/g, " ").trim();
  const words = wordCount(clean);
  const g = gestures.filter((x) => (GESTURES as readonly string[]).includes(x));
  const prompt = `Fixed camera. The ${subjectOf(gender)} looks directly at the camera and says: "${clean}"${g.length ? ` Natural movement: ${g.join(", ")}.` : " Natural, small movements."} Lips match the words. Same person, same room, same light.`;
  return { prompt, words, tooLong: words > maxWords(seconds) };
}

/** Seconds a talking clip can be for a long video with a character (Kling allows 3 to 15; these keep a line of speech natural). */
export const LONG_CLIP_SECONDS = [6, 8, 10, 12] as const;
export const MAX_SCRIPT_CLIPS = 40;

/**
 * Splits a script into the lines the character says, one per clip: whole sentences first, and a sentence that is too long for one clip is cut at word boundaries.
 * Each line is at most `maxWords(seconds)` words. Pure, so the screen can show how many clips (and credits) a script needs before anything is made.
 */
export function splitScript(script: string, seconds: number): string[] {
  const cap = maxWords(seconds);
  const sentences = script.replace(/\s+/g, " ").trim().split(/(?<=[.!?…।])\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur: string[] = [];
  const flush = () => { if (cur.length) { lines.push(cur.join(" ")); cur = []; } };
  for (const s of sentences) {
    const w = s.split(" ");
    if (w.length > cap) { flush(); for (let i = 0; i < w.length; i += cap) lines.push(w.slice(i, i + cap).join(" ")); continue; }
    if (cur.length + w.length > cap) flush();
    cur.push(...w);
  }
  flush();
  return lines;
}
