// Turns one planned slot + its words + a background into a complete ThumbnailSpec. Pure (no files, no network), so it is easy to test.

import { clamp, newImageLayer } from "./layers";
import { LAYOUTS, presetByKey, resolvePalette } from "./presets";
import { rng, type Slot } from "./variants";
import { THUMB_W, dimsOf, type Background, type Badge, type ImageLayer, type ThumbnailBrief, type ThumbnailSpec } from "./types";

/** Keeps a picture's centre far enough from the edges that none of it is cut off. */
const placeCentre = (x: number, w: number): number => clamp(x, Math.min(0.5, w / 2) + 0.02, 1 - Math.min(0.5, w / 2) - 0.02);

export type BackgroundChoice = { kind: "image"; src: string } | { kind: "designed" };

const numberIn = (s: string): string => s.match(/\d{1,4}/)?.[0] ?? "";

export function buildSpec(args: { slot: Slot; hook: string[]; highlight: string; brief: ThumbnailBrief; bg: BackgroundChoice; index: number; seed: number }): ThumbnailSpec {
  const { slot, brief, index } = args;
  const preset = presetByKey(brief.preset);
  const def = LAYOUTS[slot.layout];
  const palette = resolvePalette(slot.palette, brief.brandKit ? { primary: brief.brandPrimary, secondary: brief.brandSecondary } : { primary: "", secondary: "" });
  const r = rng(args.seed + index * 101);

  const background: Background = args.bg.kind === "image"
    ? { kind: "image", src: args.bg.src, x: [-0.5, 0, 0.5][index % 3], y: [0, -0.3, 0.3][Math.floor(index / 3) % 3], zoom: 1 + (index % 2) * 0.2, blur: slot.layout === "minimal-word" ? 4 : 0, darken: palette.text === "#FFFFFF" ? 0.3 : 0.05 }
    : { kind: "designed", art: preset.art[index % preset.art.length], seed: Math.floor(r() * 100000), darken: 0 };

  const badges: Badge[] = [];
  if (slot.layout === "number-badge") {
    const n = numberIn(brief.title);
    badges.push(n ? { kind: "number", text: n, x: 0.19, y: 0.5, scale: 1.9 } : { kind: "label", text: "WATCH THIS", x: 0.22, y: 0.5, scale: 1.6 });
  } else if (slot.layout === "object-hero") {
    badges.push({ kind: "arrow", text: "", x: 0.66, y: 0.48, scale: 1.2 }, { kind: "circle", text: "", x: 0.84, y: 0.44, scale: 1.3 });
  }

  const face = brief.faceImage && def.face ? { src: brief.faceImage, scale: 1, offsetY: 0 } : undefined;

  // The user's own pictures go on the side away from the words. Layouts where the words fill the width (or a face takes the other side) get a smaller picture
  // in a corner instead. The editor can move and resize every one of them.
  const overlays = (brief.overlayImages ?? []).slice(0, 2);
  const textLeft = def.text.x + def.text.w / 2 < THUMB_W / 2;
  const images = overlays.map((o, i): ImageLayer => {
    const l = newImageLayer(o.src, o.ar, dimsOf(brief));
    // number-badge has its badge on the left and the words on the right, so it also gets the small corner picture.
    const wide = slot.layout === "big-center" || slot.layout === "minimal-word" || slot.layout === "number-badge";
    const w = def.face ? Math.min(l.w, 0.17) : wide ? Math.min(l.w, 0.2) : Math.min(l.w * 1.15, 0.34);
    const x = def.face ? (def.text.x + def.text.w / 2) / THUMB_W : wide ? 0.85 : textLeft ? 0.78 : 0.22;
    const y = def.face ? 0.82 : wide ? 0.76 : overlays.length === 2 ? (i === 0 ? 0.3 : 0.7) : 0.5;
    return { ...l, w, x: placeCentre(x, w), y };
  });
  return {
    layout: slot.layout, paletteKey: slot.palette, palette, ...(brief.aspect && brief.aspect !== "16:9" ? { aspect: brief.aspect } : {}),
    hook: args.hook, highlight: args.highlight, emphasis: slot.emphasis, font: preset.font,
    text: { upper: preset.upper, strokeWidth: preset.strokeWidth, shadow: preset.shadow, align: def.align, scale: 1 },
    background, ...(face ? { face } : {}), ...(images.length ? { images } : {}), badges, logo: brief.brandKit ? brief.logo : "",
  };
}
