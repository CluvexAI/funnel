// Colour variations: the same design in another colour theme. Only the palette changes; the words, layout, pictures and positions stay exactly as they are.

import { COLOUR_THEMES, themeByKey } from "./presets";
import { scoreSpec } from "./score";
import type { ThumbnailSpec, ThumbnailVariant } from "./types";

export const MAX_COLOUR_VARIANTS = 12;

/** The spec in a colour theme. An unknown theme leaves it unchanged. */
export function applyTheme(spec: ThumbnailSpec, themeKey: string): ThumbnailSpec {
  const t = themeByKey(themeKey);
  return t ? { ...spec, palette: { ...t.palette }, theme: t.key } : spec;
}

/** Is the design already in this theme (same colours)? */
export function inTheme(spec: ThumbnailSpec, themeKey: string): boolean {
  const t = themeByKey(themeKey);
  return !!t && (Object.keys(t.palette) as (keyof typeof t.palette)[]).every((k) => t.palette[k].toUpperCase() === spec.palette[k].toUpperCase());
}

/** New variants of one design, one per chosen theme: unknown and repeated themes are skipped, and so is the theme it is already in. At most MAX_COLOUR_VARIANTS. */
export function colourVariants(src: ThumbnailVariant, themeKeys: readonly string[], title: string, newId: () => string, now = Date.now()): ThumbnailVariant[] {
  const out: ThumbnailVariant[] = [];
  for (const key of [...new Set(themeKeys)]) {
    const t = themeByKey(key);
    if (!t || inTheme(src.spec, key) || out.length >= MAX_COLOUR_VARIANTS) continue;
    const spec = applyTheme(src.spec, key);
    out.push({ ...src, id: newId(), spec, score: scoreSpec(spec, { title }), favourite: false, exportUrl: undefined, note: `Colour variation: ${t.name}.`, createdAt: now + out.length });
  }
  return out;
}

export const THEME_KEYS: readonly string[] = COLOUR_THEMES.map((t) => t.key);
