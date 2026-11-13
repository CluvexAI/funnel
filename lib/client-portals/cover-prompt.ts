// The store's hero banner picture (Store Studio → AI Content Agent → "Hero cover art"). A cinematic product photograph in the
// store's own palette, with the bottom third left dark/light and empty so the logo card and store name sit on it, and a
// subject that fits the business. Pure — no network — so the prompt can be tested; ai-content.ts sends it to the image model.

import type { IndustryId } from "./ai-products";

export interface CoverPalette {
  /** The store's accent in effect (#RRGGBB). */
  accent: string;
  /** Whether the store's canvas is dark or light. */
  mode: "dark" | "light";
}

function hsl(hex: string): { h: number; s: number; l: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x8b5cf6;
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s, l };
}

/** A colour word an image model understands. */
export function colourName(hex: string): string {
  const { h, s, l } = hsl(hex);
  if (s < 0.12) return l < 0.25 ? "charcoal" : l > 0.75 ? "pearl white" : "silver";
  const tone = l < 0.32 ? "deep " : l > 0.72 ? "soft " : "";
  const hue =
    h < 12 || h >= 350 ? "red"
    : h < 22 ? "vermilion"
    : h < 40 ? "orange"
    : h < 52 ? "amber"
    : h < 65 ? "golden yellow"
    : h < 95 ? "lime green"
    : h < 150 ? "emerald green"
    : h < 175 ? "jade green"
    : h < 195 ? "teal"
    : h < 215 ? "cyan"
    : h < 250 ? "royal blue"
    : h < 275 ? "indigo"
    : h < 295 ? "violet"
    : h < 320 ? "magenta"
    : h < 340 ? "hot pink"
    : "rose";
  return `${tone}${hue}`;
}

/** Hue-shift a colour, e.g. orange → magenta for the second stop of the glow. */
export function shiftHue(hex: string, degrees: number): string {
  const { h, s, l } = hsl(hex);
  const nh = (h + degrees + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((nh / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = nh < 60 ? [c, x, 0] : nh < 120 ? [x, c, 0] : nh < 180 ? [0, c, x] : nh < 240 ? [0, x, c] : nh < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}

/** Warm accents get a cool rim light and the other way round, so the picture has both temperatures. */
function rimLight(accent: string): string {
  const { h } = hsl(accent);
  return h < 70 || h >= 330 ? "cool blue and teal" : h >= 150 && h < 260 ? "warm amber" : "cool blue";
}

const DIGITAL = /\b(digital|software|saas|app|apps|tech|technology|online|web|website|seo|marketing|agency|template|templates|course|courses|ai|it|computer|electronics?)\b/i;

/** What the picture is of: category level only — it never claims a specific product or service. */
export function coverSubject(industry: IndustryId | null, niche: string): { subject: string; pose: string } {
  if (DIGITAL.test(niche) || industry === "agency") {
    return { subject: "a modern silver laptop", pose: "with the lid half-open, tilted at a low angle, floating just above the surface" };
  }
  switch (industry) {
    case "restaurant":
      return { subject: "a single beautifully plated signature dish on a dark stone surface", pose: "shot at a low three-quarter angle with a little steam rising" };
    case "salon":
      return { subject: "elegant beauty and grooming tools beside a glass bottle of product", pose: "arranged on a dark glossy surface at a low angle" };
    case "fitness":
      return { subject: "a pair of sleek training shoes and a kettlebell", pose: "resting on a dark polished floor at a low angle" };
    default:
      return { subject: "a premium product box and a single hero product", pose: "centred on a dark reflective surface at a low angle" };
  }
}

export interface CoverPromptInput {
  businessName: string;
  niche: string;
  industry: IndustryId | null;
  palette: CoverPalette;
}

/** Things the image must not contain — appended as "Avoid:" because the image API has no negative-prompt field. */
export const COVER_AVOID = "text, watermarks, brand logos, people, hands, cluttered background, cartoon or illustration, low resolution, blur, extra screens";

export function coverPrompt({ niche, industry, palette }: CoverPromptInput): string {
  const { subject, pose } = coverSubject(industry, niche);
  const a = colourName(palette.accent);
  // Warm accents glow toward red / magenta like a sunset; cool ones drift toward the next hue along.
  const warm = hsl(palette.accent).h < 70 || hsl(palette.accent).h >= 330;
  const b = colourName(shiftHue(palette.accent, warm ? -45 : 40));
  const rim = rimLight(palette.accent);
  const accentKey = hsl(palette.accent).h;
  const deepTone = accentKey >= 190 && accentKey < 270 ? "navy" : accentKey >= 270 && accentKey < 340 ? "deep aubergine-black" : accentKey >= 90 && accentKey < 190 ? "deep green-black" : "charcoal";

  if (palette.mode === "light") {
    return [
      `Cinematic high-key product photograph of ${subject}, ${pose}, in a bright pearl-white studio.`,
      `The surface glows with a soft ${a} to ${b} pastel gradient that spills over the reflective surface, with ${rim} rim light along the edges.`,
      "Airy off-white background, soft bloom and haze, glossy reflections, shallow depth of field, ultra-sharp detail, minimalist premium aesthetic.",
      "The subject sits in the upper-centre of the frame with large empty light negative space around it, and the bottom third fades smoothly into white for a logo and title overlay.",
      "Photorealistic, 85mm lens, 21:9 banner.",
      `Avoid: ${COVER_AVOID}.`,
    ].join(" ");
  }
  return [
    `Cinematic dark product photograph of ${subject}, ${pose}, in a pitch-black studio.`,
    `The light source glows with a vivid ${a} to ${b} gradient that spills softly over the surface and the reflective floor, with subtle ${rim} rim light along the edges.`,
    `Deep ${deepTone}-black background, dramatic chiaroscuro lighting, soft light bloom and haze, glossy reflections, shallow depth of field, ultra-sharp detail, minimalist premium aesthetic.`,
    "The subject sits in the upper-centre of the frame with large empty dark negative space around it, and the bottom third fades smoothly into darkness for a logo and title overlay.",
    "Photorealistic, 85mm lens, high contrast, 21:9 banner.",
    `Avoid: ${COVER_AVOID}.`,
  ].join(" ");
}
