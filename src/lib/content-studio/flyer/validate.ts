// Cleans what the owner types and stops invented claims. A flyer may only say what the owner typed: discounts, prices and numbers come from the brief, and
// words like "free", "guaranteed", "best" or "#1" appear only when the owner typed them.

import { ASPECT_KEYS, CAMPAIGN_TYPES, FONT_KEYS, MAX_VARIATIONS, MIN_VARIATIONS, SCHEME_KEYS, STYLE_KEYS, type CampaignType, type FlyerCampaign, type FlyerDesign, type FlyerFont, type FlyerProfile, type FlyerSpec, type Layer, type FlyerScheme, type FlyerStyle } from "./types";

/** Plain text on one line: no markup, links, emojis or control characters. */
export function clean(v: unknown, max: number, multiline = false): string {
  if (typeof v !== "string") return "";
  const s = v.replace(/<[^>]*>/g, "").replace(/https?:\/\/\S+|www\.\S+/gi, (m) => m).replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, "").replace(multiline ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, " ");
  return (multiline ? s.replace(/[ \t]+/g, " ") : s.replace(/\s+/g, " ")).trim().slice(0, max);
}
const hex = (v: unknown, fb: string): string => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : fb);
const url = (v: unknown): string => (typeof v === "string" && /^\/api\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(v) ? v : "");
const date = (v: unknown): string => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : "");
const oneOf = <T extends string>(list: readonly T[], v: unknown, fb: T): T => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : fb);

export function cleanProfile(raw: unknown, base: FlyerProfile): FlyerProfile {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof FlyerProfile, max: number, multi = false) => (typeof r[k] === "string" ? clean(r[k], max, multi) : base[k]);
  return {
    businessName: pick("businessName", 80), category: pick("category", 80), description: pick("description", 400, true), website: pick("website", 120), phone: pick("phone", 30),
    address: pick("address", 160), logo: typeof r.logo === "string" ? url(r.logo) : base.logo, primary: hex(r.primary, base.primary), secondary: hex(r.secondary, base.secondary), tagline: pick("tagline", 80),
  };
}

export function cleanCampaign(raw: unknown, base: FlyerCampaign): FlyerCampaign {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof FlyerCampaign, max: number, multi = false) => (typeof r[k] === "string" ? clean(r[k], max, multi) : (base[k] as string));
  return {
    type: oneOf(CAMPAIGN_TYPES, r.type, base.type) as CampaignType, title: pick("title", 80), mainOffer: pick("mainOffer", 90), price: pick("price", 24), discount: pick("discount", 24),
    description: pick("description", 300, true), audience: pick("audience", 100), startDate: typeof r.startDate === "string" ? date(r.startDate) : base.startDate,
    endDate: typeof r.endDate === "string" ? date(r.endDate) : base.endDate, cta: pick("cta", 28), terms: pick("terms", 160),
  };
}

export function cleanDesign(raw: unknown, base: FlyerDesign): FlyerDesign {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = Math.round(Number(r.variations));
  return {
    style: oneOf(STYLE_KEYS, r.style, base.style) as FlyerStyle, scheme: oneOf(SCHEME_KEYS, r.scheme, base.scheme) as FlyerScheme, font: oneOf(FONT_KEYS, r.font, base.font) as FlyerFont,
    mood: typeof r.mood === "string" ? clean(r.mood, 40) : base.mood, variations: Number.isFinite(n) ? Math.max(MIN_VARIATIONS, Math.min(MAX_VARIATIONS, n)) : base.variations,
    mode: r.mode === "photo" ? "photo" : r.mode === "promotional" ? "promotional" : base.mode, photoUrl: typeof r.photoUrl === "string" ? url(r.photoUrl) : base.photoUrl,
  };
}

export const isAspect = (v: unknown): v is (typeof ASPECT_KEYS)[number] => typeof v === "string" && (ASPECT_KEYS as readonly string[]).includes(v);

/** What a campaign needs before it can be made. Returns the first problem, or null. */
export function campaignProblem(p: FlyerProfile, c: FlyerCampaign): string | null {
  if (!p.businessName) return "Add the business name.";
  if (!c.title && !c.mainOffer) return "Add a campaign title or the main offer.";
  if (c.startDate && c.endDate && c.endDate < c.startDate) return "The end date is before the start date.";
  if ((c.type === "offer") && !c.mainOffer && !c.discount && !c.price) return "A special offer needs the offer, a discount or a price.";
  return null;
}

// ── The claim guard ──
const RISKY = /\b(free|guaranteed?|best|cheapest|#\s?1|number\s?one|no\.?\s?1|100\s?%|risk[- ]free|miracle|unlimited|lowest price|world[- ]class)\b/gi;
const numbersIn = (s: string): string[] => (s.match(/\d[\d.,]*/g) ?? []).map((x) => x.replace(/[.,]+$/, ""));

/** Everything the owner typed, as one string the guard compares against. */
export const typedText = (p: FlyerProfile, c: FlyerCampaign): string =>
  [p.businessName, p.category, p.description, p.tagline, c.title, c.mainOffer, c.price, c.discount, c.description, c.audience, c.cta, c.terms, c.startDate, c.endDate].join(" ");

/** Problems in a piece of copy: risky words the owner did not type, and numbers (prices, discounts, dates) that are not in the brief. */
export function claimProblems(text: string, typed: string): string[] {
  const out: string[] = [];
  const have = typed.toLowerCase();
  for (const m of new Set((text.match(RISKY) ?? []).map((x) => x.toLowerCase()))) if (!have.includes(m)) out.push(`"${m}" is a claim you did not write.`);
  const known = new Set(numbersIn(typed));
  for (const n of new Set(numbersIn(text))) if (!known.has(n)) out.push(`The number ${n} is not in your brief.`);
  return out;
}
export const claimSafe = (text: string, typed: string): boolean => claimProblems(text, typed).length === 0;

// ── Editor saves ──
const num = (v: unknown, lo: number, hi: number, d: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const upload = (v: unknown, d: string): string => (typeof v === "string" && /^\/api\/uploads\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(v) ? v : d);

/** Applies an editor's changes to a design. Only layers the design already has can change, and only their position, size, colours and words: the editor cannot add a layer, a script or an outside picture. */
export function cleanSpec(raw: unknown, base: FlyerSpec): FlyerSpec {
  const r = (raw && typeof raw === "object" ? raw : {}) as { layers?: unknown };
  const edits = new Map<string, Record<string, unknown>>();
  for (const l of Array.isArray(r.layers) ? r.layers : []) if (l && typeof l === "object" && typeof (l as { id?: unknown }).id === "string") edits.set((l as { id: string }).id, l as Record<string, unknown>);
  const layers = base.layers.map((b): Layer => {
    const e = edits.get(b.id);
    if (!e || b.locked) return b;
    const geo = { x: num(e.x, -0.2, 1.2, b.x), y: num(e.y, -0.2, 1.2, b.y), w: num(e.w, 0.02, 1.4, b.w), h: num(e.h, 0.02, 1.4, b.h), rotate: num(e.rotate, -45, 45, b.rotate) };
    switch (b.kind) {
      case "text": return { ...b, ...geo, text: typeof e.text === "string" ? clean(e.text, b.role === "terms" ? 240 : 140, true) : b.text, colour: hex(e.colour, b.colour), size: num(e.size, 8, 400, b.size), weight: num(e.weight, 300, 900, b.weight), upper: typeof e.upper === "boolean" ? e.upper : b.upper, align: e.align === "left" || e.align === "center" || e.align === "right" ? e.align : b.align, stroke: num(e.stroke, 0, 12, b.stroke), strokeColour: hex(e.strokeColour, b.strokeColour) };
      case "shape": return { ...b, ...geo, fill: hex(e.fill, b.fill), opacity: num(e.opacity, 0, 1, b.opacity) };
      case "image": return { ...b, ...geo, src: upload(e.src, b.src) };
      case "logo": return { ...b, ...geo };
      case "background": return { ...b, darken: num(e.darken, 0, 0.9, b.darken) };
    }
  });
  return { ...base, layers };
}
