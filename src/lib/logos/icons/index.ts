// The icon library: lookups and the ranking that puts the right icons first for an industry and its keywords.

import { industryByName } from "../industries";
import { ICON_ROWS, type IconRow } from "./data";
import { PHOSPHOR_ROWS, type PhosphorRow } from "./phosphor-data";

/** A two-tone icon is two filled shapes on a 256 grid; a line icon is strokes on a 24 grid. */
export interface LogoIcon { key: string; groups: readonly string[]; tags: readonly string[]; markup: string; duo?: { tone: string; main: string } }

const BY_KEY = new Map<string, LogoIcon>([
  ...PHOSPHOR_ROWS.map(([key, groups, tags, tone, main]: PhosphorRow): [string, LogoIcon] => [key, { key, groups, tags, markup: "", duo: { tone, main } }]),
  ...ICON_ROWS.map(([key, groups, tags, markup]: IconRow): [string, LogoIcon] => [key, { key, groups, tags, markup }]),
]);
export const ICONS: readonly LogoIcon[] = [...BY_KEY.values()];
export const iconByKey = (key: string): LogoIcon | undefined => BY_KEY.get(key);
export const hasIcon = (key: string): boolean => BY_KEY.has(key);
export const iconLabel = (key: string): string => key.replace(/^ph-/, "").replace(/-/g, " ");
export const isDuo = (key: string): boolean => !!BY_KEY.get(key)?.duo;
/** The second colour for a two-tone icon: the accent when the icon is in the brand colour, otherwise a soft shade of itself. */
export function toneFor(fill: string, primary: string, accent: string, secondary: string): string {
  if (fill.toUpperCase() !== primary.toUpperCase()) return fill;
  return accent.toUpperCase() !== fill.toUpperCase() ? accent : secondary;
}

export const ICON_GROUPS: readonly { key: string; label: string }[] = [
  { key: "general", label: "General" }, { key: "business", label: "Business" }, { key: "marketing", label: "Marketing" }, { key: "tech", label: "Technology" },
  { key: "food", label: "Food & drink" }, { key: "fitness", label: "Fitness" }, { key: "beauty", label: "Beauty" }, { key: "health", label: "Health" },
  { key: "realestate", label: "Real estate" }, { key: "education", label: "Education" }, { key: "retail", label: "Retail" }, { key: "travel", label: "Travel" },
  { key: "auto", label: "Auto" }, { key: "legal", label: "Legal" }, { key: "creative", label: "Creative" }, { key: "nature", label: "Nature" },
  { key: "community", label: "Community" }, { key: "pets", label: "Pets" }, { key: "construction", label: "Construction" }, { key: "cleaning", label: "Cleaning" }, { key: "music", label: "Music" },
];

/** Higher is better: keyword hits in the name and tags first, then the industry's own groups, then general icons. */
export function scoreIcon(icon: LogoIcon, industry: string, keywords: readonly string[]): number {
  const ind = industryByName(industry);
  let s = 0;
  for (const raw of keywords) {
    const k = raw.toLowerCase().trim();
    if (k.length < 2) continue;
    const name = icon.key.replace(/^ph-/, "").replace(/-/g, " ");
    if (name === k || icon.key === k) s += 8;
    else if (name.includes(k) || k.includes(name)) s += 4;
    if (icon.tags.some((t) => t === k)) s += 5;
    else if (icon.tags.some((t) => t.includes(k) || (k.length > 3 && k.includes(t)))) s += 2;
  }
  if (icon.groups.some((g) => ind.groups.includes(g))) s += 3;
  if (icon.groups.includes("general")) s += 1;
  if (icon.duo) s += 1; // the two-tone set looks richer, so it leads when relevance is level
  return s;
}

export function rankIcons(industry: string, keywords: readonly string[], limit = ICONS.length): LogoIcon[] {
  return [...ICONS].map((i) => ({ i, s: scoreIcon(i, industry, keywords) })).sort((a, b) => b.s - a.s || a.i.key.localeCompare(b.i.key)).slice(0, limit).map((x) => x.i);
}

export function searchIcons(query: string, group = ""): LogoIcon[] {
  const q = query.toLowerCase().trim();
  return ICONS.filter((i) => (!group || i.groups.includes(group)) && (!q || i.key.includes(q) || i.tags.some((t) => t.includes(q))));
}
