// The generation engine: pure and deterministic. The same inputs and seed always give the same logos. It combines the chosen icons, colour
// palettes, slogans, layouts and font pairings, drops anything that fails the checks (contrast, text inside the artboard), makes sure every
// chosen icon and palette appears, and returns up to `max` distinct variations. No network, no AI.

import { contrast } from "@/lib/theme/engine";
import { industryByName } from "./industries";
import { LAYOUT_KEYS, type LayoutKey, type LogoSpec, type Palette, type ShapeKind, type TextLayer } from "./types";
import { PAIRINGS, textWidth, type Pairing, type StyleTag } from "./fonts";
import { buildLayout } from "./layouts";
import { fitPalette } from "./palettes";

export interface EngineInput {
  name: string;
  industry: string;
  iconKeys: string[];
  palettes: Palette[];
  slogans: string[];
  seed: number;
  max?: number;
  layouts?: LayoutKey[];
  /** The styles the owner ticked (Minimal, Bold, Elegant, Organic). Empty = the industry's own styles, with some variety. */
  styles?: StyleTag[];
}

/** What each style prefers: layouts and container shapes. Combined when several styles are ticked. */
const STYLE_LAYOUTS: Record<StyleTag, LayoutKey[]> = { minimal: ["horizontal", "stacked", "wordmark", "stamp", "frame"], bold: ["badge", "monogram", "stacked", "horizontal", "emblem", "stamp"], elegant: ["stacked", "wordmark", "monogram", "frame", "emblem"], organic: ["stacked", "badge", "horizontal", "monogram", "emblem", "frame"] };
const STYLE_SHAPES: Record<StyleTag, ShapeKind[]> = { minimal: ["circle", "rounded"], bold: ["rounded", "hex", "shield"], elegant: ["shield", "circle"], organic: ["circle", "rounded"] };

/** A small seeded random generator (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const SHAPES: ShapeKind[] = ["circle", "rounded", "shield", "hex"];

/** Does every text fit inside the artboard, and does the name read on the background? */
export function checkSpec(spec: LogoSpec): boolean {
  const ok = (t: TextLayer): boolean => {
    if (t.arc) return textWidth(t.text, t.font, t.size, t.weight, t.tracking, t.textCase === "upper") <= Math.PI * t.arc.r * 0.86;
    const w = textWidth(t.text, t.font, t.size, t.weight, t.tracking, t.textCase === "upper");
    const left = t.anchor === "start" ? t.x : t.anchor === "end" ? t.x - w : t.x - w / 2;
    return left >= 20 && left + w <= spec.canvas.w - 20 && t.y <= spec.canvas.h - 20 && t.y - t.size >= 0;
  };
  const name = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name");
  if (!name || contrast(name.fill, spec.palette.bg) < 4.5) return false;
  return spec.layers.every((l) => l.kind !== "text" || ok(l));
}

export function generateLogos(input: EngineInput): LogoSpec[] {
  const max = Math.max(1, Math.min(input.max ?? 24, 48));
  const rand = rng(input.seed || 1);
  const ind = industryByName(input.industry);
  const palettes = input.palettes.map(fitPalette);
  if (!palettes.length || !input.name.trim()) return [];
  const icons: (string | null)[] = input.iconKeys.length ? input.iconKeys : [null];
  const slogans: (string | null)[] = input.slogans.length ? [...input.slogans, null] : [null];
  const layoutsFor = (icon: string | null): LayoutKey[] => (input.layouts ?? LAYOUT_KEYS).filter((l) => (icon ? true : l === "wordmark" || l === "monogram" || l === "emblem" || l === "frame" || l === "stamp"));
  const wanted: StyleTag[] = input.styles?.length ? input.styles : ind.styles;
  const strict = !!input.styles?.length;
  const moody: readonly Pairing[] = PAIRINGS.filter((p) => wanted.includes(p.style));
  const styleLayouts = (icon: string | null): LayoutKey[] => { const l = [...new Set(wanted.flatMap((w) => STYLE_LAYOUTS[w]))]; return layoutsFor(icon).filter((k) => !strict || l.includes(k)); };
  const shapesFor = [...new Set(wanted.flatMap((w) => STYLE_SHAPES[w]))];
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];

  // 1. A wide pool of valid candidates. Layouts and font pairs are walked in turn (not drawn at random), so the pool already holds every kind.
  const pool: LogoSpec[] = [];
  const seen = new Set<string>();
  const total = Math.max(icons.length, palettes.length);
  const poolSize = Math.min(max * 7, 200);
  const offStyle = PAIRINGS.filter((p) => !wanted.includes(p.style));
  for (let i = 0; pool.length < poolSize && i < poolSize * 4; i++) {
    const icon = i < total ? icons[i % icons.length] : pick(icons);
    const palette = i < total ? palettes[i % palettes.length] : pick(palettes);
    const layouts = styleLayouts(icon);
    if (!layouts.length) continue;
    const layout = layouts[(i + Math.floor(rand() * layouts.length)) % layouts.length];
    // Unless the owner ticked styles, a third of the candidates borrow a font pair from the other styles: that is the mix.
    const fromOther = !strict && offStyle.length > 0 && i % 3 === 2;
    const pairing = fromOther ? pick(offStyle) : moody.length ? moody[(i + Math.floor(rand() * moody.length)) % moody.length] : pick(PAIRINGS);
    const slogan = pick(slogans);
    const shape = pick(strict && shapesFor.length ? shapesFor : SHAPES);
    const sig = `${icon}|${palette.id}|${layout}|${pairing.key}|${slogan ?? ""}|${layout === "badge" || layout === "monogram" ? shape : ""}`;
    if (seen.has(sig)) continue;
    const built = buildLayout(layout, { name: input.name.trim(), slogan: slogan ?? "", iconKey: icon }, palette, pairing.key, shape);
    const spec: LogoSpec = { v: 1, canvas: built.canvas, bg: built.bg, layers: built.layers, palette, seed: Math.floor(rand() * 2 ** 31), layout, pairing: pairing.key };
    if (!checkSpec(spec)) continue;
    seen.add(sig);
    pool.push(spec);
  }

  // 2. Pick `max` of them one at a time, always the one least like what is already chosen: another layout, another font, another colour set,
  //    another icon. This is what keeps the set from being one style repeated.
  const traits = (sp: LogoSpec): string[] => {
    const nm = sp.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name");
    const ic = sp.layers.find((l) => l.kind === "icon");
    return [`L:${sp.layout}`, `P:${sp.pairing}`, `F:${nm?.font ?? ""}`, `C:${sp.palette.id}`, `I:${ic && ic.kind === "icon" ? ic.iconKey : "-"}`, `B:${sp.bg.kind}`, `U:${nm?.textCase ?? ""}`, `A:${nm?.anchor ?? ""}`];
  };
  const WEIGHT = [3, 3, 2, 2, 2, 1, 1, 1]; // layout and font pair matter most
  const used = new Map<string, number>();
  const chosen: LogoSpec[] = [];
  const left = [...pool];
  while (chosen.length < max && left.length) {
    let best = 0, bestScore = Infinity;
    for (let k = 0; k < left.length; k++) {
      const t = traits(left[k]);
      let sc = 0;
      t.forEach((x, n) => { sc += (used.get(x) ?? 0) * WEIGHT[n]; });
      sc += rand() * 0.9; // a little shuffle between equals, so Shuffle gives a new set
      if (sc < bestScore) { bestScore = sc; best = k; }
    }
    const [pick1] = left.splice(best, 1);
    traits(pick1).forEach((x) => used.set(x, (used.get(x) ?? 0) + 1));
    chosen.push(pick1);
  }
  return chosen;
}

/** The same logo in another layout: keeps the text, icon and colours, rebuilds the positions. */
export function relayout(spec: LogoSpec, layout: LayoutKey): LogoSpec {
  const name = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "name");
  const slogan = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "slogan");
  const icon = spec.layers.find((l) => l.kind === "icon");
  const built = buildLayout(layout, { name: name?.text ?? "Brand", slogan: slogan?.text ?? "", iconKey: icon && icon.kind === "icon" ? icon.iconKey : null }, spec.palette, spec.pairing, "circle");
  return { ...spec, canvas: built.canvas, layers: built.layers, bg: spec.bg.kind === "none" ? built.bg : spec.bg, layout };
}
