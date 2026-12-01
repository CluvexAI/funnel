// Builds src/lib/theme/client-schemes.ts: dashboard "internal colour" schemes taken from the colour variations of the Lead Magnet Design tab's page
// templates (src/components/funnel/state.ts + templates.ts). Only COLOURS are taken: patterns (grid, dots, stripes, lattice, rays, glows, aurora) are
// ignored, so a template that only repeats a colour already seen (an "Ink grid" next to "Ink solid") adds nothing.
//
//   npx tsx scripts/theme/gen-client-schemes.ts          # rewrites src/lib/theme/client-schemes.ts
//
// How a template becomes a scheme (the maths is in this file, the result is committed, so reviewing a colour is reading one line):
//   dark template  : page = its darkest colour; panels, menus and lines are that colour pulled toward the template's most colourful stop.
//   light template : page = its colours averaged and lightened to a pastel; panels lighter, lines darker.
//   text           : near-white (dark) or near-black (light) with a hint of the template's hue; secondary text is checked for 4.5:1 on the panels.
// Near-duplicates (of each other and of the 12 admin schemes) are dropped.

import { writeFileSync } from "node:fs";
import { PAGE_TEMPLATES } from "../../src/components/funnel/state";
import { SCHEMES } from "../../src/lib/theme/schemes";
import { contrast, luminance, mixHex, rgbOf, safeHex } from "../../src/lib/theme/engine";

const hexesOf = (s: string): string[] => [...s.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => safeHex(m[0])).filter(Boolean);
const sat = (hex: string): number => { const [r, g, b] = rgbOf(hex).map((c) => c / 255); const max = Math.max(r, g, b), min = Math.min(r, g, b); return max === 0 ? 0 : (max - min) / max; };
const dist = (a: string, b: string): number => { const [r1, g1, b1] = rgbOf(a), [r2, g2, b2] = rgbOf(b); return Math.hypot(r1 - r2, g1 - g2, b1 - b2); };
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

interface Out { id: string; name: string; mode: "dark" | "light"; base: string; panel: string; elevated: string; border: string; text: string; text2: string }

/** Pull the secondary text toward the page colour as far as it stays readable (4.5:1) on the panels. */
function fitText2(text: string, base: string, panel: string, t: number): string {
  for (let k = t; k >= 0; k -= 0.04) { const c = mixHex(text, base, k); if (contrast(c, panel) >= 4.6 && contrast(c, base) >= 4.6) return c; }
  return text;
}

function darkScheme(name: string, stops: string[]): Out | null {
  const sorted = [...stops].sort((a, b) => luminance(a) - luminance(b));
  let base = sorted[0];
  if (luminance(base) > 0.03) base = mixHex(base, "#000000", 0.55); // a bright stop (a sunburst centre) is never the page itself
  const hue = [...stops].sort((a, b) => sat(b) * (1 + luminance(b)) - sat(a) * (1 + luminance(a)))[0] ?? base;
  const mid = sorted.length > 1 ? sorted[Math.floor(sorted.length / 2)] : hue;
  const pull = sat(hue) > 0.25 ? hue : mid;
  const panel = mixHex(mixHex(base, pull, 0.11), "#FFFFFF", 0.015);
  const elevated = mixHex(mixHex(base, pull, 0.19), "#FFFFFF", 0.035);
  const border = mixHex(mixHex(base, pull, 0.32), "#FFFFFF", 0.06);
  const text = mixHex("#F4F4F8", pull, 0.05);
  const text2 = fitText2(text, base, panel, 0.42);
  if (contrast(text, panel) < 7) return null;
  return { id: `tpl-${slug(name)}`, name, mode: "dark", base, panel, elevated, border, text, text2 };
}

function lightScheme(name: string, stops: string[]): Out | null {
  const avg = stops.reduce((acc, s) => mixHex(acc, s, 1 / (stops.indexOf(s) + 1)), stops[0]);
  const hue = [...stops].sort((a, b) => sat(b) - sat(a))[0] ?? avg;
  let base = mixHex(avg, "#FFFFFF", 0.5);
  if (luminance(base) < 0.72) base = mixHex(base, "#FFFFFF", 0.4);
  const panel = mixHex(base, "#FFFFFF", 0.62);
  const elevated = mixHex(base, "#000000", 0.035);
  const border = mixHex(mixHex(base, "#000000", 0.12), hue, 0.08);
  const text = mixHex("#14141A", hue, 0.12);
  const text2 = fitText2(text, base, panel, 0.38);
  if (contrast(text, panel) < 8 || contrast(text2, panel) < 4.5) return null;
  return { id: `tpl-${slug(name)}`, name, mode: "light", base, panel, elevated, border, text, text2 };
}

const PATTERN = /\b(grid|dots|stripes|lattice|glow|spot|rays|graph paper|top spot|corner|left glow|rising)\b/i;
const tidy = (n: string): string => n.replace(/\s+(solid|grid|dots|stripes|lattice|rays)$/i, "").replace(/^\w/, (c) => c.toUpperCase());

const candidates: Out[] = [];
const seenBase = new Set<string>();
for (const t of PAGE_TEMPLATES) {
  // Pattern-only variants repeat a solid's colour: skip them (a colour no solid or gradient has still comes in through its own template below).
  const stops = hexesOf(t.bg);
  if (stops.length === 0) continue; // var(--bg-base) and the like: the platform's own look is already "Platform default"
  const isPattern = PATTERN.test(t.name) || t.category === "textured" || (t.category === "radial" && stops.length === 1);
  if (isPattern && seenBase.has(stops[0])) continue;
  const light = !!t.light || stops.every((s) => luminance(s) > 0.5);
  const vivid = t.name === "Sunset" || t.name === "Aqua" || t.name === "Magenta" || t.name === "Lime pop" || t.name === "Tangerine";
  if (vivid) continue; // saturated page backgrounds are for a landing page, not a working dashboard
  const out = light ? lightScheme(tidy(t.name), stops) : darkScheme(tidy(t.name), stops);
  if (out) { candidates.push(out); seenBase.add(stops[0]); }
}

const kept: Out[] = [];
const taken = new Set<string>(SCHEMES.map((s) => s.id));
const references = SCHEMES.map((s) => ({ base: s.base, panel: s.panel, border: s.border, mode: s.mode })) as { base: string; panel: string; border: string; mode: string }[];
for (const c of candidates) {
  // The same colour again = the page, the panels and the lines all within a hair of an existing one (dark pages are all close to black, so the
  // panels and lines, where the hue shows, decide).
  if ([...references, ...kept].some((r) => r.mode === c.mode && dist(r.base, c.base) < 9 && dist(r.panel, c.panel) < 11 && dist(r.border, c.border) < 14)) continue;
  let id = c.id; for (let i = 2; taken.has(id); i++) id = `${c.id}-${i}`;
  taken.add(id);
  kept.push({ ...c, id });
}

// Friendlier names where the template's own name is a pattern word or repeats another's.
const RENAME: Record<string, string> = {
  "tpl-paper-6": "Parchment", "tpl-paper-2": "Paper", "tpl-grid-green": "Evergreen", "tpl-grid-charcoal": "Charcoal", "tpl-white": "Snow",
  "tpl-sunburst-red": "Scarlet", "tpl-sunburst-orange": "Amber night", "tpl-sunburst-teal": "Lagoon", "tpl-sunburst-pink": "Fuchsia night", "tpl-ember-2": "Rust",
};
for (const k of kept) if (RENAME[k.id]) k.name = RENAME[k.id];

const hueOf = (hex: string): number => { const [r, g, b] = rgbOf(hex).map((c) => c / 255); const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min; if (!d) return 0; const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) : max === g ? (b - r) / d + 2 : (r - g) / d + 4; return h * 60; };
const order = (a: Out, b: Out) => (sat(mixHex(a.panel, a.border, 1)) < 0.12 ? -1 : 0) - (sat(mixHex(b.panel, b.border, 1)) < 0.12 ? -1 : 0) || hueOf(a.border) - hueOf(b.border);
const dark = kept.filter((s) => s.mode === "dark").sort(order);
const light = kept.filter((s) => s.mode === "light").sort(order);

const line = (s: Out) => `  { id: "${s.id}", name: "${s.name}", mode: "${s.mode}", base: "${s.base}", panel: "${s.panel}", elevated: "${s.elevated}", border: "${s.border}", text: "${s.text}", text2: "${s.text2}" },`;
const file = `// GENERATED by scripts/theme/gen-client-schemes.ts: do not edit by hand (change the script and run it again).
// Dashboard "internal colour" schemes for white-label clients, taken from the colour variations of the Lead Magnet Design tab's page templates:
// ${dark.length} dark and ${light.length} light. Patterns were ignored; only colours were taken. They sit beside the 12 schemes in ./schemes.ts, which the
// admin's Branding page keeps to itself.

import type { Scheme } from "./schemes";

export const TEMPLATE_SCHEMES: readonly Scheme[] = [
${[...dark, ...light].map(line).join("\n")}
];
`;
writeFileSync("src/lib/theme/client-schemes.ts", file);
console.log(`candidates ${candidates.length}, kept ${kept.length} (dark ${dark.length}, light ${light.length})`);
