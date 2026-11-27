// Server side: text drawn as shapes from the bundled fonts' outlines (the same files the Logo Maker uses), so an exported thumbnail needs no installed font
// and looks exactly like the live preview. A line with characters the fonts don't have stays as live text.

import { CHARSET, METRICS } from "@/lib/logos/font-metrics";
import { fontByKey, isCovered, nearestWeight } from "@/lib/logos/fonts";
import { LOADERS } from "@/lib/logos/outline";
import { FONT_WEIGHT } from "./presets";
import type { Outliner } from "./render-svg";
import type { FontKey, ThumbnailSpec } from "./types";

const IDX = new Map([...CHARSET].map((c, i) => [c, i]));
const num = (v: number): string => String(Math.round(v * 100) / 100);

/** Loads the one font file the spec uses and returns the function that draws a run of text as paths. */
export async function makeOutliner(spec: Pick<ThumbnailSpec, "font">): Promise<Outliner> {
  const font = fontByKey(spec.font);
  const key = font ? `${font.key}-${nearestWeight(font, FONT_WEIGHT[spec.font as FontKey])}` : "";
  const load = LOADERS[key];
  const table = load ? (await load()).default : null;
  const m = METRICS[key];
  return (text, x, y, size) => {
    if (!table || !m || !isCovered(text)) return null;
    const k = Math.round((size / m.upm) * 100000) / 100000;
    let cx = x;
    const parts: string[] = [];
    for (const ch of text) {
      const i = IDX.get(ch) ?? 0;
      const d = table[ch];
      if (d) parts.push(`<path transform="translate(${num(cx)} ${num(y)}) scale(${k})" d="${d}"/>`);
      cx += (m.adv[i] / m.upm) * size;
    }
    return parts.join("");
  };
}
