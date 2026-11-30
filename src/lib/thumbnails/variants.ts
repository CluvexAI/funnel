// The slot planner: a run of N variants is made by crossing a few axes (hook angle, layout, palette, emphasis), so six thumbnails are six real choices
// and not six near-copies. A pure function: the same input and seed always give the same slots, which keeps "regenerate" and the tests predictable.

import { LAYOUTS, presetByKey } from "./presets";
import { HOOK_ANGLES, type BackgroundSource, type Emphasis, type HookAngle, type LayoutKey, type PaletteKey, type PresetKey } from "./types";

export interface Slot { angle: HookAngle; layout: LayoutKey; palette: PaletteKey; emphasis: Emphasis }
export interface PlanInput { count: number; preset: PresetKey; hasFace: boolean; backgroundSource: BackgroundSource; brandKit: boolean; seed?: number }

/** Small seeded generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function shuffled<T>(items: readonly T[], rand: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const COUNTS = [4, 6, 8] as const;
export const cleanCount = (n: unknown): number => (COUNTS as readonly number[]).includes(Number(n)) ? Number(n) : 6;

export function planSlots(input: PlanInput): Slot[] {
  const count = Math.max(1, Math.min(8, Math.floor(input.count)));
  const preset = presetByKey(input.preset);
  const rand = rng(input.seed ?? 1);
  // Layouts that need a face are skipped when there is no face photo. The preset's own layouts come first, then the rest, so a run still has variety.
  // The hero-object layout points an arrow at the picture, so it needs a photo or an AI image to point at.
  const usable = (k: LayoutKey) => (input.hasFace || !LAYOUTS[k].needsFace) && (input.backgroundSource !== "designed" || k !== "object-hero");
  const own = preset.layouts.filter(usable);
  const rest = (Object.keys(LAYOUTS) as LayoutKey[]).filter((k) => usable(k) && !own.includes(k));
  const layouts = [...shuffled(own, rand), ...shuffled(rest, rand)];
  const palettes = preset.palettes.filter((p) => p !== "brand" || input.brandKit);
  if (!palettes.length) palettes.push("contrast");
  const angles = shuffled(HOOK_ANGLES, rand);
  const emphases: Emphasis[] = ["box", "none", "underline", "box"];

  const slots: Slot[] = [];
  const used = new Set<string>();
  for (let i = 0; i < count; i++) {
    const angle = angles[i % angles.length];
    // The first layouts are all different (at least 3 when there are 4 or more variants); after that the pair (angle, layout) just must not repeat.
    let layout = layouts[i % layouts.length];
    for (let k = 0; k < layouts.length && used.has(`${angle}|${layout}`); k++) layout = layouts[(i + k + 1) % layouts.length];
    used.add(`${angle}|${layout}`);
    slots.push({ angle, layout, palette: palettes[i % palettes.length], emphasis: layout === "minimal-word" ? "none" : emphases[i % emphases.length] });
  }
  return slots;
}
