// One run: plan the slots, write the words, make the backgrounds, build and score every variant. Nothing here charges credits or saves anything: the
// routes do that around it, so a failure refunds cleanly.

import { configuredProviders } from "@/lib/content-studio/llm";
import { kieConfigured } from "@/lib/ai-images/kie";
import { openAiImagesConfigured } from "@/lib/ai-images/openai";
import type { WorkspaceId } from "@/lib/workspace";
import { realDeps, writeHooks, type Deps, type Hook } from "./agent";
import { buildSpec, type BackgroundChoice } from "./build";
import { aiBackground } from "./render";
import { evaluateVariants } from "./evaluate";
import { scoreSpec } from "./score";
import { newId } from "./store";
import { planSlots, type Slot } from "./variants";
import type { AspectKey, ThumbnailBrief, ThumbnailVariant } from "./types";

/** Whether a language model is set up. Without one the rules write the words, which costs nothing. */
export const modelAvailable = (): boolean => configuredProviders().some((p) => p !== "builtin");
export const aiImagesAvailable = (): boolean => kieConfigured() || openAiImagesConfigured();

/** The credits one run costs, so the page can show it before the click. */
export function runUnits(brief: Pick<ThumbnailBrief, "background">, count: number, flags = { model: modelAvailable(), images: aiImagesAvailable() }): number {
  return (flags.model ? 1 : 0) + (brief.background === "ai" && flags.images ? count : 0);
}

export interface RunDeps extends Deps {
  image: (scene: string, ws: WorkspaceId, aspect?: AspectKey) => Promise<string | null>;
  /** The Quality Assurance Engine: scores every variant and fixes the weak ones (evaluate.ts). Left out, the variants keep their quick score. */
  quality?: (variants: ThumbnailVariant[], brief: ThumbnailBrief) => Promise<ThumbnailVariant[]>;
}
export const realRunDeps: RunDeps = { ...realDeps, image: aiBackground, quality: (v, b) => evaluateVariants(v, b) };

async function makeBackgrounds(brief: ThumbnailBrief, hooks: Hook[], ws: WorkspaceId, deps: RunDeps): Promise<{ bg: BackgroundChoice; note: string }[]> {
  if (brief.background === "upload" && brief.sourceImages.length) return hooks.map((_, i) => ({ bg: { kind: "image", src: brief.sourceImages[i % brief.sourceImages.length] }, note: "" }));
  if (brief.background === "ai") {
    if (!aiImagesAvailable()) return hooks.map(() => ({ bg: { kind: "designed" }, note: "AI images are not set up, so designed art was used." }));
    // Three at a time: it keeps one run from flooding the image service.
    const out: { bg: BackgroundChoice; note: string }[] = new Array(hooks.length);
    for (let i = 0; i < hooks.length; i += 3) {
      await Promise.all(hooks.slice(i, i + 3).map(async (h, k) => {
        const url = await deps.image(h.scenePrompt, ws, brief.aspect).catch(() => null);
        out[i + k] = url ? { bg: { kind: "image", src: url }, note: "" } : { bg: { kind: "designed" }, note: "The AI image was not available, so designed art was used." };
      }));
    }
    return out;
  }
  return hooks.map(() => ({ bg: { kind: "designed" }, note: "" }));
}

export interface RunResult { variants: ThumbnailVariant[]; engine: "model" | "rules"; fallbacks: number }

export async function runGeneration(brief: ThumbnailBrief, count: number, ws: WorkspaceId, seed = Date.now() % 100000, deps: RunDeps = realRunDeps, now = Date.now()): Promise<RunResult> {
  const slots = planSlots({ count, preset: brief.preset, hasFace: !!brief.faceImage, backgroundSource: brief.background, brandKit: brief.brandKit, seed });
  const { hooks, engine } = await writeHooks({ title: brief.title, description: brief.description, niche: brief.niche, language: brief.language, slots }, deps);
  const bgs = await makeBackgrounds(brief, hooks, ws, deps);
  const variants = slots.map((slot, i): ThumbnailVariant => {
    const spec = buildSpec({ slot, hook: hooks[i].hook, highlight: hooks[i].highlight, brief, bg: bgs[i].bg, index: i, seed });
    return { id: newId("var"), spec, angle: slot.angle, origin: hooks[i].origin, note: bgs[i].note, reason: hooks[i].reason, score: scoreSpec(spec, { title: brief.title }), favourite: false, createdAt: now + i };
  });
  return { variants: deps.quality ? await deps.quality(variants, brief) : variants, engine, fallbacks: bgs.filter((b) => b.note).length };
}

/** A new take on one variant: it keeps what the caller asks to keep (layout and palette), and gets new words and a new background. */
export async function regenerateOne(brief: ThumbnailBrief, old: ThumbnailVariant, keep: { layout: boolean; palette: boolean }, ws: WorkspaceId, seed = Date.now() % 100000, deps: RunDeps = realRunDeps, now = Date.now()): Promise<ThumbnailVariant> {
  // A new version keeps the shape the design is in now, even if the project was started in another one.
  const shaped: ThumbnailBrief = { ...brief, aspect: old.spec.aspect };
  const base: Slot = { angle: old.angle, layout: old.spec.layout, palette: old.spec.paletteKey, emphasis: old.spec.emphasis };
  const fresh = planSlots({ count: 4, preset: shaped.preset, hasFace: !!shaped.faceImage, backgroundSource: shaped.background, brandKit: shaped.brandKit, seed })[0];
  const slot: Slot = { angle: fresh.angle, layout: keep.layout ? base.layout : fresh.layout, palette: keep.palette ? base.palette : fresh.palette, emphasis: fresh.emphasis };
  const { hooks } = await writeHooks({ title: shaped.title, description: shaped.description, niche: shaped.niche, language: shaped.language, slots: [slot] }, deps);
  const [bg] = await makeBackgrounds(shaped, hooks, ws, deps);
  const spec = buildSpec({ slot, hook: hooks[0].hook, highlight: hooks[0].highlight, brief: shaped, bg: bg.bg, index: Math.abs(seed) % 6, seed });
  const made: ThumbnailVariant = { id: newId("var"), spec, angle: slot.angle, origin: hooks[0].origin, note: bg.note, reason: hooks[0].reason, score: scoreSpec(spec, { title: shaped.title }), favourite: false, createdAt: now };
  return deps.quality ? (await deps.quality([made], shaped))[0] : made;
}
