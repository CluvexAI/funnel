// AI Ads — the Claude AI Employee builds the whole ad from everything chosen in the Instant Ad Builder (niche, discount,
// what to promote, platforms) plus the business's Inserts: up to 3 ad copies, 3 headlines, 3 descriptions, a call to action
// and the brief for the ad image. Claude when ANTHROPIC_API_KEY is set (same convention as lib/ai-ads/promote.ts), otherwise a
// built-in draft, so the builder always produces an ad. The key is server-side only; model output is treated as plain text.
// This file is imported by browser components, so it must stay free of server-only code: createAd lives in create-ad-server.ts.

import { nicheAdDraft, offerFor } from "@/components/ai-ads/niches";

export const CTAS = ["Learn more", "Sign up", "Get quote", "Call now", "Send message", "Book now"] as const;
export type Cta = (typeof CTAS)[number];

export const IMAGE_THEMES = ["sunrise", "ocean", "bold", "fresh", "night"] as const;
export type ImageTheme = (typeof IMAGE_THEMES)[number];

/** What the ad image shows. The browser draws it (components/ai-ads/ad-image.ts); Claude only writes the brief. */
export interface AdImageSpec {
  headline: string;
  subline: string;
  badge: string;
  theme: ImageTheme;
  icon: string;
}

export interface CreateAdInput {
  niche: string;
  discount: string;
  /** What the ad promotes (chosen / written in "What Will This Ad Promote?"). */
  offer: string;
  platforms: { meta: boolean; google: boolean };
  creativeMode: "ai" | "blank";
  business: { name?: string; city?: string; website?: string; phone?: string; ownerName?: string; testimonialLinks?: string[] };
}

export interface CreatedAd {
  adCopies: string[];
  headlines: string[];
  descriptions: string[];
  cta: Cta;
  image: AdImageSpec;
  engine: "claude" | "builtin";
}

export const clean = (v: unknown, n: number): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, " ").replace(/[ \t]+/g, " ").trim().slice(0, n) : "";

/** Cut at a word boundary so a clamped headline never ends mid-word. */
export function fit(text: string, max: number): string {
  const t = clean(text, 400).replace(/\s+/g, " ");
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s,;:—-]+$/, "");
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const EMOJI = /\p{Extended_Pictographic}\uFE0F?\u200D?/gu;
export const trailingEmoji = (s: string): string => (s.match(/\p{Extended_Pictographic}️?/gu) ?? []).pop() ?? "";

export function builtinAd(input: CreateAdInput): CreatedAd {
  const niche = input.niche || "your business";
  const base = offerFor(niche);
  const offerRaw = clean(input.offer, 200) || base.title;
  const offer = offerRaw.replace(EMOJI, "").replace(/\s+/g, " ").trim() || base.title;
  const draft = nicheAdDraft(niche, { ...base, title: offer });
  const where = input.business.city ? ` in ${input.business.city}` : "";
  const name = input.business.name || "";
  // Our own headlines (cut at word boundaries): the offer first, then the niche and the call to action.
  const headlines = [offer, `Top-Rated ${niche} Near You`, `${base.cta} Today`].map((h) => fit(h, 30)).filter(Boolean);
  const unique = (list: string[]) => [...new Set(list)];
  const includes = base.includes.split("\n");
  const adCopies = unique([
    clean(draft.primaryText, 600),
    `${offer}${where}. ${includes.join(" · ")}. ${base.urgency} — book${name ? ` with ${name}` : " now"}.`,
    `Looking for ${niche}${where}? ${name ? `${name} makes` : "We make"} it easy: ${includes[0].toLowerCase()}. ${base.urgency}.`,
  ]).slice(0, 3);
  const descriptions = unique([...draft.descriptions, includes.join(" · "), `${base.urgency} — ${base.cta}`]).map((d) => fit(d, 90)).filter(Boolean);
  const cta = (CTAS.find((c) => c.toLowerCase() === base.cta.toLowerCase()) ?? "Learn more") as Cta;
  return {
    adCopies,
    headlines: unique(headlines).slice(0, 3),
    descriptions: descriptions.slice(0, 3),
    cta,
    image: {
      headline: fit(offer, 44),
      subline: fit(includes.join(" · "), 70),
      badge: fit(base.urgency, 26),
      theme: IMAGE_THEMES[hash(niche) % IMAGE_THEMES.length],
      icon: trailingEmoji(offerRaw) || "✨",
    },
    engine: "builtin",
  };
}


/** Validate the request body of POST /api/ai-ads/create-ad. */
export function parseCreateAdInput(body: Record<string, unknown>): CreateAdInput | null {
  const niche = clean(body.niche, 120);
  if (!niche) return null;
  const p = (body.platforms && typeof body.platforms === "object" ? body.platforms : {}) as Record<string, unknown>;
  return {
    niche,
    discount: clean(body.discount, 60),
    offer: clean(body.offer, 300),
    platforms: { meta: p.meta === true, google: p.google === true },
    creativeMode: body.creativeMode === "blank" ? "blank" : "ai",
    business: {},
  };
}
