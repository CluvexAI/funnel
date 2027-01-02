// Ideal Customer Persona: what a persona's thumbnail graphic is made of. Pure and deterministic: the same persona always gets the same
// colours and shapes, so a thumbnail never changes between visits and nothing has to be stored. The picture itself is drawn by
// components/ideal-persona/persona-thumb.tsx (SVG, no external image, no cost).

import type { Persona } from "./persona";

export const THUMB_W = 640;
export const THUMB_H = 360;

/** A small stable number from text (FNV-1a). */
export function hashOf(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Break text into at most `lines` lines of about `max` characters, ending with an ellipsis when it had to be cut. */
export function wrap(text: string, max: number, lines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (next.length <= max || !cur) { cur = next; continue; }
    out.push(cur); cur = words[i];
    if (out.length === lines) break;
  }
  if (out.length < lines && cur) out.push(cur);
  const used = out.slice(0, lines);
  const all = words.join(" ");
  if (used.join(" ").length < all.length && used.length) {
    const last = used[used.length - 1];
    used[used.length - 1] = `${last.length > max - 1 ? last.slice(0, max - 1).trimEnd() : last}…`;
  }
  return used;
}

export interface ThumbSpec {
  hue: number;
  /** Three colours, light to dark, for the background. */
  colors: [string, string, string];
  accent: string;
  initials: string;
  first: string;
  title: string;
  sub: string;
  tagline: string[];
  /** Where the soft circles sit, as fractions of the picture. */
  orbs: { x: number; y: number; r: number; o: number }[];
  rings: number;
}

/** The first letter of up to two words. Combining marks (Hindi vowel signs and the like) stay inside their word. */
const initialsOf = (name: string): string => {
  const words = name.replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const letter = (w?: string) => [...(w ?? "")].find((c) => /[\p{L}\p{N}]/u.test(c)) ?? "";
  return (letter(words[0]) + letter(words[1])).toUpperCase() || "?";
};

export function thumbSpec(p: Pick<Persona, "name" | "tagline" | "demographics">): ThumbSpec {
  const h = hashOf(`${p.name}|${p.tagline}`);
  const hue = h % 360;
  const hue2 = (hue + 35 + ((h >>> 9) % 50)) % 360;
  const [first, ...rest] = p.name.split(/,|:| the | - /i);
  const label = rest.join(" ").trim();
  const sub = [p.demographics.role, p.demographics.age].filter(Boolean).join(" · ") || label;
  return {
    hue,
    colors: [`hsl(${hue} 72% 46%)`, `hsl(${hue2} 70% 34%)`, `hsl(${(hue2 + 20) % 360} 65% 16%)`],
    accent: `hsl(${(hue + 160) % 360} 90% 72%)`,
    initials: initialsOf(first),
    first: first.trim().slice(0, 22) || p.name.slice(0, 22),
    title: wrap(label || p.name, 26, 2).join(" "),
    sub: sub.slice(0, 48),
    tagline: wrap(p.tagline, 34, 2),
    orbs: [0, 1, 2].map((i) => ({ x: ((h >>> (i * 5)) % 100) / 100, y: ((h >>> (i * 5 + 3)) % 100) / 100, r: 0.18 + (((h >>> (i * 4)) % 30) / 100), o: 0.18 + i * 0.06 })),
    rings: 3 + (h % 3),
  };
}
