// Text as shapes. The bundled fonts' letter outlines are turned into <path> elements, so an exported SVG or PNG looks the same everywhere and
// needs no font installed. The outline files are large, so they load only when an export is made (dynamic imports, one per font file).

import { isCovered, fontByKey, nearestWeight, textWidth } from "./fonts";
import { METRICS, CHARSET } from "./font-metrics";
import { renderSvg } from "./render-svg";
import type { LogoSpec, TextLayer } from "./types";

type Table = Record<string, string>;
export const LOADERS: Record<string, () => Promise<{ default: Table }>> = {
  "inter-500": () => import("./glyphs/inter-500"), "inter-700": () => import("./glyphs/inter-700"), "inter-800": () => import("./glyphs/inter-800"),
  "manrope-500": () => import("./glyphs/manrope-500"), "manrope-700": () => import("./glyphs/manrope-700"), "manrope-800": () => import("./glyphs/manrope-800"),
  "poppins-500": () => import("./glyphs/poppins-500"), "poppins-700": () => import("./glyphs/poppins-700"), "poppins-800": () => import("./glyphs/poppins-800"),
  "jakarta-500": () => import("./glyphs/jakarta-500"), "jakarta-700": () => import("./glyphs/jakarta-700"), "jakarta-800": () => import("./glyphs/jakarta-800"),
  "playfair-400": () => import("./glyphs/playfair-400"), "playfair-700": () => import("./glyphs/playfair-700"),
  "cormorant-500": () => import("./glyphs/cormorant-500"), "cormorant-700": () => import("./glyphs/cormorant-700"),
  "nunito-500": () => import("./glyphs/nunito-500"), "nunito-700": () => import("./glyphs/nunito-700"), "nunito-800": () => import("./glyphs/nunito-800"),
  "quicksand-500": () => import("./glyphs/quicksand-500"), "quicksand-700": () => import("./glyphs/quicksand-700"),
  "grotesk-500": () => import("./glyphs/grotesk-500"), "grotesk-700": () => import("./glyphs/grotesk-700"),
};

const IDX = new Map([...CHARSET].map((c, i) => [c, i]));
const num = (v: number): string => String(Math.round(v * 100) / 100);

function fileKeyOf(l: TextLayer): string | null {
  const f = fontByKey(l.font);
  return f ? `${f.key}-${nearestWeight(f, l.weight)}` : null;
}

/** The SVG with every text layer drawn as shapes. A layer using characters the fonts don't have stays as live text. */
export async function renderOutlined(spec: LogoSpec, opts: { background?: boolean; previewBg?: string } = {}): Promise<string> {
  const keys = [...new Set(spec.layers.flatMap((l) => (l.kind === "text" ? [fileKeyOf(l)] : [])).filter((k): k is string => !!k))];
  const tables = new Map<string, Table>();
  await Promise.all(keys.map(async (k) => { const load = LOADERS[k]; if (load) tables.set(k, (await load()).default); }));

  const outline = (l: TextLayer): string | null => {
    const key = fileKeyOf(l);
    const table = key ? tables.get(key) : undefined;
    const m = key ? METRICS[key] : undefined;
    const text = l.textCase === "upper" ? l.text.toUpperCase() : l.text;
    if (!table || !m || !isCovered(text)) return null;
    const k = l.size / m.upm;
    const total = textWidth(text, l.font, l.size, l.weight, l.tracking, false);
    let x = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - total : l.x - total / 2;
    const parts: string[] = [];
    if (l.arc) {
      // Each letter is turned to follow the circle: its middle sits on the arc, the text centred on the top (or bottom) of the circle.
      const { r, side } = l.arc;
      let d = -total / 2;
      for (const ch of text) {
        const i = IDX.get(ch) ?? 0;
        const adv = (m.adv[i] / m.upm) * l.size;
        const glyph = table[ch];
        if (glyph) {
          const phi = (d + adv / 2) / r;
          const px = l.x + r * Math.sin(phi), py = side === "top" ? l.y - r * Math.cos(phi) : l.y + r * Math.cos(phi);
          const rot = ((side === "top" ? phi : -phi) * 180) / Math.PI;
          parts.push(`<path transform="translate(${num(px)} ${num(py)}) rotate(${num(rot)}) translate(${num(-adv / 2)} 0) scale(${Math.round(k * 100000) / 100000})" d="${glyph}"/>`);
        }
        d += adv + l.tracking;
      }
      return `<g fill="${/^#[0-9a-fA-F]{6}$/.test(l.fill) ? l.fill : "#000000"}">${parts.join("")}</g>`;
    }
    for (const ch of text) {
      const i = IDX.get(ch) ?? 0;
      const d = table[ch];
      if (d) parts.push(`<path transform="translate(${num(x)} ${num(l.y)}) scale(${Math.round(k * 100000) / 100000})" d="${d}"/>`);
      x += (m.adv[i] / m.upm) * l.size + l.tracking;
    }
    return `<g fill="${/^#[0-9a-fA-F]{6}$/.test(l.fill) ? l.fill : "#000000"}">${parts.join("")}</g>`;
  };
  return renderSvg(spec, { ...opts, outlineText: outline });
}
