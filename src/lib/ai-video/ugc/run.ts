// Creates a UGC ad project (a Long video project with source "ugc"): checks everything the browser sent, plans the scenes, prices them. Nothing is charged here:
// startLong checks the balance and the scenes are paid for one by one as their clips are asked for. Server only.

import { kieConfigured } from "@/lib/ai-images/kie";
import { KIE_VOICES } from "@/lib/ai-images/kie-models";
import type { WorkspaceId } from "@/lib/workspace";
import { characterPrices } from "../characters/run";
import { getCharacter } from "../characters/store";
import { getImage } from "../quick/images";
import { addLong, newLongId, newSceneId, type LongVideo, type Scene } from "../quick/long-store";
import { cleanBrief, cleanOptions, MAX_PRODUCT_PHOTOS } from "./brief";
import { estimateUgc, planUgc, type UgcScript } from "./plan";
import { reviewScript } from "./script";
import { getTemplate } from "./templates";

export type UgcMade = { ok: true; project: LongVideo } | { ok: false; status: 400 | 503; code: "invalid" | "config"; error: string };
const bad = (error: string): UgcMade => ({ ok: false, status: 400, code: "invalid", error });
const line = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");

export function cleanScriptInput(v: unknown): UgcScript | null {
  const o = (v ?? {}) as { hook?: unknown; lines?: unknown; cta?: unknown };
  const hook = line(o.hook, 300), cta = line(o.cta, 300);
  const lines = Array.isArray(o.lines) ? o.lines.map((l) => line(l, 400)).filter(Boolean).slice(0, 12) : [];
  return hook && cta ? { hook, lines, cta } : null;
}

export interface UgcInput { brief?: unknown; options?: unknown; script?: unknown; characterId?: unknown; productRefs?: unknown }

/** Everything about an ad that can be checked without making it: used for the estimate (no project) and for creating one. */
export function prepareUgc(i: UgcInput) {
  const b = cleanBrief((i.brief ?? {}) as Record<string, unknown>);
  if (!b.ok) return { ok: false as const, error: b.error };
  const o = cleanOptions((i.options ?? {}) as Record<string, unknown>, KIE_VOICES.map((v) => v.id));
  if (!o.ok) return { ok: false as const, error: o.error };
  const script = cleanScriptInput(i.script);
  if (!script) return { ok: false as const, error: "Choose or write the script first." };
  const refs = (Array.isArray(i.productRefs) ? i.productRefs : []).slice(0, MAX_PRODUCT_PHOTOS);
  for (const r of refs) if (!getImage(r)) return { ok: false as const, error: "A product photo is missing or has expired. Add it again." };
  const planned = planUgc(b.value, script, o.value.template, o.value.seconds, refs.length > 0);
  if (!planned.ok) return { ok: false as const, error: planned.error };
  return { ok: true as const, brief: b.value, options: o.value, script, refs: refs as string[], plan: planned.plan };
}

export function createUgc(ws: WorkspaceId, i: UgcInput, env: Record<string, string | undefined> = process.env): UgcMade {
  if (!kieConfigured(env)) return { ok: false, status: 503, code: "config", error: "AI video making is not set up yet. Ask your admin." };
  const ch = getCharacter(i.characterId);
  if (!ch) return bad("Choose a creator.");
  if (ch.status !== "ready" || !ch.sheetUpload) return bad("Make this creator's sheet first (Characters tab).");
  const p = prepareUgc(i);
  if (!p.ok) return bad(p.error);
  // Claims the brief does not make, invented numbers, buyer-style lines and brand names stop the ad; the screen shows the same review while writing.
  const review = reviewScript(p.script, p.brief, p.options);
  const blocking = review.issues.filter((x) => x.severity === "fix" && !/Too long/.test(x.problem));
  if (blocking.length) return bad(`Fix the script first: ${blocking[0].problem}`);
  const prices = characterPrices();
  let n = 0;
  const scenes: Scene[] = p.plan.scenes.map((s) => ({
    id: newSceneId(), prompt: s.prompt, seconds: s.seconds, status: "pending" as const, tries: 0, kind: s.kind, ...(s.line ? { line: s.line } : {}),
    ...(s.kind === "broll" && s.from === "product" && p.refs.length ? { imageRef: p.refs[n++ % p.refs.length] } : {}),
  }));
  const t = getTemplate(p.options.template)!;
  const now = Date.now();
  const project: LongVideo = {
    id: newLongId(), title: `${p.brief.product}: ${t.label}`, idea: p.brief.offer, style: "", aspect: "9:16", model: "kling-3.0/video", status: "draft", scenes,
    estimate: ws ? estimateUgc(scenes, { voiced: Boolean(p.options.voice), needPicture: true, prices }) : 0, planner: "builtin", source: "ugc", characterId: ch.id, join: true,
    ugc: { template: p.options.template, product: p.brief.product, offer: p.brief.offer, cta: p.brief.cta, brandColor: p.brief.brandColor, captions: p.options.captions, aiTag: p.options.aiTag, ...(p.options.voice ? { voice: p.options.voice } : {}), productRefs: p.refs, productInHand: p.plan.productInHand },
    createdAt: now, updatedAt: now,
  };
  addLong(project);
  return { ok: true, project };
}
