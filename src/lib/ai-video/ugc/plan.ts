// Turns a brief + a script + a template into the typed scenes of a UGC ad. Pure and unit-tested: no server imports, nothing charged, nothing generated here.

import { maxWords, wordCount } from "../characters/prompts";
import { getTemplate, recipeFor, type RecipeItem, type UgcKind, type UgcTemplate } from "./templates";
import type { UgcBrief } from "./brief";

export interface UgcScript { hook: string; lines: string[]; cta: string }
export interface PlannedUgcScene {
  kind: UgcKind;
  role: RecipeItem["role"];
  /** talk: what the creator says (also the caption). broll: on-screen text, none. cta: the end-card text. */
  line?: string;
  /** broll: the motion/shot prompt. */
  prompt: string;
  seconds: number;
  /** broll: animate the product photo ("product") or make the shot from words ("scene"). */
  from?: "product" | "scene";
}
export interface UgcPlan { scenes: PlannedUgcScene[]; productInHand: boolean }

/** What a script has to look like for a template and length: how many body lines, and the most words a line may have. */
export function scriptShape(t: UgcTemplate, seconds: number): { bodyLines: number; budgets: { hook: number; body: number[]; cta: number } } {
  const talk = recipeFor(t, seconds).filter((r) => r.kind === "talk");
  const body = talk.filter((r) => r.role === "body");
  const cap = (r: RecipeItem | undefined) => maxWords(r?.seconds ?? 5);
  return { bodyLines: body.length, budgets: { hook: cap(talk.find((r) => r.role === "hook")), body: body.map((r) => cap(r)), cta: cap(talk.find((r) => r.role === "cta")) } };
}

/** Seconds a spoken line needs: about 2.5 words a second plus a breath, within what Kling allows. */
export const talkSeconds = (line: string): number => Math.min(15, Math.max(4, Math.ceil(wordCount(line) / 2.5) + 1));
export const BROLL_SECONDS = 5; // Seedance image-to-video allows 5 or 10 seconds
export const ENDCARD_SECONDS = 2;

export function brollPrompt(item: RecipeItem, brief: UgcBrief): string {
  const what = item.from === "scene" ? `${item.hint}. Context: ${brief.product}.` : `${item.hint}. The product is ${brief.product}: ${brief.offer}.`;
  return `${what} Handheld phone-camera feel, natural light, shallow depth of field. No text, no logos, no watermarks.`.replace(/\s+/g, " ").trim().slice(0, 600);
}

export type Planned = { ok: true; plan: UgcPlan } | { ok: false; error: string };

export function planUgc(brief: UgcBrief, script: UgcScript, templateKey: string, seconds: number, hasProductPhoto: boolean): Planned {
  const t = getTemplate(templateKey);
  if (!t) return { ok: false, error: "Choose a style for the ad." };
  const recipe = recipeFor(t, seconds);
  const shape = scriptShape(t, seconds);
  if (script.lines.length < shape.bodyLines) return { ok: false, error: `This style needs ${shape.bodyLines} body line${shape.bodyLines === 1 ? "" : "s"} in the script (it has ${script.lines.length}).` };
  const scenes: PlannedUgcScene[] = [];
  let b = 0;
  for (const r of recipe) {
    if (r.kind === "talk") {
      const line = (r.role === "hook" ? script.hook : r.role === "cta" ? script.cta : script.lines[b++]).replace(/\s+/g, " ").trim();
      const cap = r.role === "hook" ? shape.budgets.hook : r.role === "cta" ? shape.budgets.cta : shape.budgets.body[b - 1];
      if (line.length < 2) return { ok: false, error: "A line of the script is empty." };
      if (wordCount(line) > cap) return { ok: false, error: `A line is too long for its clip (${wordCount(line)} words; about ${cap} at most): “${line.slice(0, 50)}…”` };
      scenes.push({ kind: "talk", role: r.role, line, prompt: line, seconds: talkSeconds(line) });
    } else if (r.kind === "broll") {
      const from = r.from === "product" && !hasProductPhoto ? "scene" : r.from ?? "scene";
      scenes.push({ kind: "broll", role: "broll", prompt: brollPrompt({ ...r, from }, brief), seconds: BROLL_SECONDS, from });
    } else {
      scenes.push({ kind: "cta", role: "endcard", line: brief.cta, prompt: "End card", seconds: ENDCARD_SECONDS });
    }
  }
  return { ok: true, plan: { scenes, productInHand: Boolean(t.productInHand && hasProductPhoto) } };
}

/** Build Credits for a plan: one creator picture (unless there already is one), a clip per talk or b-roll scene (the voiced price when a voice is chosen), the end card is free. */
export function estimateUgc(scenes: { kind?: UgcKind | string; status?: string }[], o: { voiced: boolean; needPicture: boolean; prices: { image: number; clip: number; voiced: number }; onlyRemaining?: boolean }): number {
  let total = o.needPicture ? o.prices.image : 0;
  for (const s of scenes) {
    if (o.onlyRemaining && s.status === "done") continue;
    if (s.kind === "talk") total += o.voiced ? o.prices.voiced : o.prices.clip;
    else if (s.kind === "broll") total += o.prices.clip;
  }
  return total;
}

import { subjectOf } from "../characters/prompts";
import type { Gender } from "../characters/store";

/** The one creator picture every talk clip starts from: a phone-camera, casual-room look; holding the product when the template says so. */
export function creatorPicturePrompt(o: { gender?: Gender; hairNote?: string; productInHand: boolean; product: string }): string {
  return [
    `The ${subjectOf(o.gender)} from the reference sheet films a selfie-style video on a phone, facing the camera, upper body in frame, in a casual, lived-in home with soft window light, relaxed and friendly.`,
    o.productInHand ? `They hold the product from the product photo (${o.product}) up near the camera with the label toward the viewer.` : "",
    o.hairNote ? `Keep the hair exactly as in the reference: ${o.hairNote}.` : "Keep the hairstyle exactly as in the reference.",
    "Vertical 9:16 photo, natural skin, slight phone-camera look, no text, no logos, no watermarks.",
  ].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}
