// Instant Ad Builder → the ad platforms. Pure builders (no network, no stores) that turn what the owner wrote
// into what Facebook and Google Ads accept, so they can be tested on their own. The route
// (app/api/p/[slug]/ad-launch) does the talking to Meta / Google.

import type { GoogleKeywordSpec } from "@/lib/google/ads-write";

// Emoji, pictographs, dingbats (✅ 👉 🚀 …), variation selectors and joiners.
const EMOJI_RE = /[\u{1F000}-\u{1FFFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}]/gu;

export const stripEmoji = (s: string): string => s.replace(EMOJI_RE, "").replace(/\s+/g, " ").trim();

/**
 * Fill the {{variables}} — the ad platforms would show them literally. {{Business Name}} and {{Target Area Name}} always
 * resolve; `extra` (keyed lower-case, from the Inserts tab) fills the rest. A variable nobody defined is removed, never posted.
 */
export function fillAdVariables(text: string, vars: { business: string; area: string; extra?: Record<string, string> }): string {
  let out = text
    .replace(/\{\{\s*Business Name\s*\}\}/gi, vars.business.trim() || "us")
    .replace(/\{\{\s*Target Area Name\s*\}\}/gi, vars.area.trim() || "your area");
  for (const [key, value] of Object.entries(vars.extra ?? {})) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
    out = out.replace(new RegExp(`\\{\\{\\s*${escaped}\\s*\\}\\}`, "gi"), () => value);
  }
  return out.replace(/\{\{[^{}]*\}\}/g, "").replace(/[ \t]{2,}/g, " ").replace(/ +([.,!?])/g, "$1");
}

/** Cut at a word boundary, never mid-word. */
export function clampWords(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const at = cut.lastIndexOf(" ");
  return (at > max * 0.5 ? cut.slice(0, at) : cut).replace(/[\s,.;:–—-]+$/, "");
}

const GOOGLE_HEADLINE_MAX = 30;
const GOOGLE_DESCRIPTION_MAX = 90;

/** Google Ads headlines/descriptions: no emoji, no "!" in headlines, at most one "!" in a description, hard length caps. */
export function googleAssets(input: { headline: string; businessName: string; niche: string; copy: string; area: string }): {
  headlines: string[];
  descriptions: string[];
  keywords: GoogleKeywordSpec[];
} {
  const business = stripEmoji(input.businessName);
  const niche = stripEmoji(input.niche);

  const seen = new Set<string>();
  const headlines: string[] = [];
  // Only the offer headline may be shortened; the other candidates are used whole or not at all (no cut-off phrases).
  const pushHeadline = (raw: string, mayShorten = false) => {
    const full = stripEmoji(raw).replace(/[!]+/g, "").replace(/\s+/g, " ").trim();
    if (!mayShorten && full.length > GOOGLE_HEADLINE_MAX) return;
    const h = clampWords(full, GOOGLE_HEADLINE_MAX);
    if (h.length < 3 || seen.has(h.toLowerCase())) return;
    seen.add(h.toLowerCase());
    headlines.push(h);
  };
  pushHeadline(input.headline, true);
  pushHeadline(business);
  pushHeadline(niche);
  pushHeadline(`${niche} Near You`);
  pushHeadline(`Visit ${business}`);
  pushHeadline("Get Started Today");
  pushHeadline("Contact Us Today");
  pushHeadline("Friendly, Professional Service");

  const lines = fillAdVariables(input.copy, { business, area: input.area })
    .split(/\n+|(?<=[.!?])\s+/)
    .map((l) => stripEmoji(l).replace(/!+/g, ".").replace(/\.{2,}/g, ".").trim())
    .filter((l) => l.length >= 20);
  const descriptions: string[] = [];
  for (const l of lines) {
    const d = clampWords(l, GOOGLE_DESCRIPTION_MAX);
    if (d.length >= 20 && !descriptions.some((x) => x.toLowerCase() === d.toLowerCase())) descriptions.push(d);
    if (descriptions.length === 3) break;
  }
  for (const fallback of [clampWords(`${business} — ${niche}. Get in touch today to get started.`, GOOGLE_DESCRIPTION_MAX), "Friendly, professional service. Contact us today."]) {
    if (descriptions.length >= 2) break;
    if (!descriptions.includes(fallback)) descriptions.push(fallback);
  }

  const keywords: GoogleKeywordSpec[] = [];
  const pushKeyword = (text: string, matchType: GoogleKeywordSpec["matchType"]) => {
    const t = text.toLowerCase().replace(/[^\p{L}\p{N}\s'&-]/gu, "").replace(/\s+/g, " ").trim();
    if (t.length < 3 || keywords.some((k) => k.text === t && k.matchType === matchType)) return;
    keywords.push({ text: t, matchType });
  };
  pushKeyword(niche, "phrase");
  pushKeyword(`${niche} near me`, "phrase");
  if (input.area.trim()) pushKeyword(`${niche} ${input.area}`, "phrase");
  pushKeyword(business, "exact");

  return { headlines: headlines.slice(0, 15), descriptions: descriptions.slice(0, 4), keywords };
}

/** The https link the ad sends people to: what the owner typed, else the business website, else the public shop page. */
export function pickDestination(...candidates: (string | null | undefined)[]): string | null {
  for (const c of candidates) {
    const v = (c ?? "").trim();
    if (!v) continue;
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v}`;
    if (!/^https:\/\//i.test(withScheme)) continue;
    try {
      const u = new URL(withScheme);
      if (!u.hostname.includes(".") || /^(localhost|127\.|10\.|192\.168\.)/.test(u.hostname)) continue;
      return u.toString();
    } catch {
      /* try the next one */
    }
  }
  return null;
}

export type LaunchPlatform = "facebook" | "google";

export interface PlatformOutcome {
  platform: LaunchPlatform;
  ok: boolean;
  /** Created ids (campaign / ad) — never tokens. */
  ids?: Record<string, string>;
  /** Everything is created paused: the owner switches it on in the platform. */
  status?: "PAUSED" | "ENABLED";
  error?: string;
  code?: string;
}
