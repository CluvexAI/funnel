// Slogan ideas without any AI: templates filled with the industry and the keywords, by tone. All plain text, no markup, capped at 60.

import { MAX_SLOGAN } from "./types";
import { industryByName, type Tone } from "./industries";

const TEMPLATES: Record<Tone, string[]> = {
  friendly: ["{K} made easy", "Your friendly {I}", "Good {k} every day", "{K} with a smile", "Where {k} feels like home", "Little things, big {k}"],
  professional: ["Trusted {k} you can rely on", "{K} done right", "Excellence in {k}", "Your partner in {k}", "Clear {k}, real results", "Built on {k}"],
  bold: ["Own your {k}", "{K}. No limits.", "Built for {i}", "Go further with {k}", "{K} that moves you", "Make {k} count"],
  luxury: ["Refined {k}", "The art of {k}", "Timeless {i}", "Crafted {k}", "Where {k} meets elegance", "Pure {k}"],
};

const up = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The characters allowed in a logo's text: letters, digits, spaces and common punctuation. Control characters and angle brackets are dropped. */
export function cleanLogoText(v: unknown, max: number): string {
  return (typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
}

export function builtinSlogans(industry: string, keywords: readonly string[], tone: Tone, limit = 6): string[] {
  const ind = industryByName(industry);
  const kws = [...keywords.map((k) => k.toLowerCase().trim()).filter((k) => k.length >= 2), ...ind.keywords];
  const out: string[] = [];
  const seen = new Set<string>();
  const pool = [...TEMPLATES[tone], ...TEMPLATES.friendly.slice(0, 2)];
  for (let i = 0; out.length < limit && i < pool.length * 3; i++) {
    const t = pool[i % pool.length];
    const k = kws[i % kws.length] ?? "quality";
    const s = cleanLogoText(t.replace(/\{K\}/g, up(k)).replace(/\{k\}/g, k).replace(/\{I\}/g, up(ind.name.toLowerCase())).replace(/\{i\}/g, ind.name.toLowerCase().split(" & ")[0]), MAX_SLOGAN);
    if (s && !seen.has(s.toLowerCase())) { seen.add(s.toLowerCase()); out.push(s); }
  }
  return out;
}

export function builtinKeywords(industry: string, name: string): string[] {
  const ind = industryByName(industry);
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  return [...new Set([...ind.keywords.slice(0, 5), ...words.slice(0, 2)])].slice(0, 8);
}
