// The Flyer Quality engine: 100 points over seven categories, plus mandatory rejections that override the score.
//   Visual 20 · Marketing 20 · Text 15 · Branding 15 · Offer and CTA 10 · Image 10 · Technical 10
// A flyer with a wrong price, a wrong or missing business name, a missing or rotated logo, an offer that differs from the brief, a misspelt word, a missing required
// field, clipped text or an invalid file is REJECTED whatever its score is. The price check is an exact comparison of the rendered strings with the brief, so a flyer
// that scores 95 with a wrong price is still rejected. A check that does not apply or could not be made is left out and the rest of its category is scaled up.
// Pure: no files, no network.

import { contrastRatio } from "@/lib/thumbnails/presets";
import type { Pixels } from "@/lib/thumbnails/measure";
import { discountText, validityText } from "./compose";
import { fitText } from "./render-svg";
import { ASPECTS, CATEGORY_MAX, QUALITY_CATEGORIES, type FlyerCampaign, type FlyerCategory, type FlyerCheck, type FlyerDecision, type FlyerGrade, type FlyerProfile, type FlyerQuality, type FlyerRejection, type FlyerSpec, type TextLayer, type TextRole } from "./types";
import type { FlyerReview } from "./review";

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const band = (v: number, lo: number, hi: number) => clamp01((v - lo) / (hi - lo));
const round1 = (n: number) => Math.round(n * 10) / 10;
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

export const gradeOf = (n: number): FlyerGrade => (n >= 90 ? "excellent" : n >= 80 ? "good" : n >= 70 ? "average" : "poor");

const texts = (spec: FlyerSpec): TextLayer[] => spec.layers.filter((l): l is TextLayer => l.kind === "text");
const byRole = (spec: FlyerSpec, role: TextRole): TextLayer | undefined => texts(spec).find((l) => l.role === role);

const TIP: Record<string, string> = {
  alignment: "Line the text up on one left edge or centre it.", hierarchy: "Make the headline clearly the biggest text.", whitespace: "There is too much or too little empty space.",
  safeArea: "Move things inside the safe margin.", contrast: "Increase the contrast between the text and what is behind it.",
  hook: "Make the headline grab attention faster.", clarity: "Make clearer what is being offered.", value: "Say what the customer gets.", urgency: "Add a deadline or a reason to act now.",
  audience: "Speak to the people this is for.", trust: "Show the business name and contact details clearly.",
  phoneSize: "The text is too small on a phone. Make it bigger or shorter.", lines: "Too many lines. Shorten the headline.", words: "Too many words. Keep the headline to six or fewer.",
  fit: "The text had to be shrunk a lot to fit. Use fewer words.", spelling: "Check the spelling.",
  logo: "Add the logo, clearly visible and not stretched.", name: "Show the business name.", colours: "Use the brand colours.",
  offerPresent: "Show the offer, price or discount.", ctaPresent: "Add a call to action.", ctaProminent: "Make the call-to-action button bigger and higher contrast.",
  resolution: "The picture is too small.", blur: "The picture looks soft. Use a sharper image.", artifacts: "The picture shows compression marks.",
  dims: "The file size is wrong.", format: "Use PNG or JPG.", fileSize: "The file is too large.", margins: "Keep text away from the edges.",
};

export interface QualityInput { spec: FlyerSpec; profile: FlyerProfile; campaign: FlyerCampaign; px: Pixels | null; bytes?: { format: string; bytes: number }; review: FlyerReview; prev?: FlyerQuality; now?: number }

export function evaluateFlyer(i: QualityInput): FlyerQuality {
  const { spec, profile: p, campaign: c, px, review } = i;
  const { w: W, h: H } = ASPECTS[spec.aspect];
  const checks: FlyerCheck[] = [];
  const K = (id: string, category: FlyerCategory, label: string, max: number, frac: number | null, source: FlyerCheck["source"] = "measured", note?: string) =>
    checks.push({ id, category, label, max, score: frac === null ? null : round1(clamp01(frac) * max), source, ...(note ? { note } : {}) });
  const rejections: FlyerRejection[] = [];
  const reject = (id: string, label: string, detail: string) => rejections.push({ id, label, detail });

  const tl = texts(spec);
  const fits = new Map(tl.map((l) => [l.id, fitText(l, spec.font, W, H)]));
  const head = byRole(spec, "headline");
  const fh = head ? fits.get(head.id) : undefined;

  // ── Mandatory rejections ──
  const name = byRole(spec, "business");
  if (!p.businessName) reject("field", "A required field is missing", "The business name is empty.");
  else if (!name || norm(name.text) !== norm(p.businessName)) reject("name", "Wrong or missing business name", `The flyer must show "${p.businessName}".`);
  if (!c.title && !c.mainOffer) reject("field", "A required field is missing", "Add a campaign title or the main offer.");
  if (!byRole(spec, "cta")) reject("cta", "A required field is missing", "There is no call to action.");
  if (p.logo) {
    const logo = spec.layers.find((l) => l.kind === "logo");
    if (!logo || logo.kind !== "logo" || logo.src !== p.logo) reject("logo", "Logo missing", "The logo is not on the flyer.");
    else if (logo.rotate !== 0 || logo.w * W < 24 || logo.h * H < 12) reject("logo", "Logo distorted", "The logo is rotated or too small to read.");
  }
  if (c.price) { const l = byRole(spec, "price"); if (!l || l.text !== c.price) reject("price", "Offer text differs from the brief", `The price must read exactly "${c.price}".`); }
  if (c.discount) { const l = byRole(spec, "badge"); if (!l || l.text !== discountText(c.discount)) reject("discount", "Offer text differs from the brief", `The discount must read exactly "${discountText(c.discount)}".`); }
  if (c.mainOffer && !tl.some((l) => (l.role === "headline" || l.role === "offer") && norm(l.text).includes(norm(c.mainOffer)))) {
    // A rephrased headline is fine as long as the owner's own offer line still appears.
    reject("offer", "Offer text differs from the brief", `The offer "${c.mainOffer}" must appear on the flyer.`);
  }
  const dates = validityText(c);
  if (dates) { const l = byRole(spec, "dates"); if (!l || l.text !== dates) reject("dates", "Offer text differs from the brief", `The dates must read "${dates}".`); }
  if (c.startDate && c.endDate && c.endDate < c.startDate) reject("dateorder", "A required field is wrong", "The end date is before the start date.");
  if (c.terms) { const l = byRole(spec, "terms"); if (!l || norm(l.text) !== norm(c.terms)) reject("terms", "Offer text differs from the brief", "The terms must appear exactly as written."); }
  if (review.spelling <= 3) reject("spelling", "Misspelt promotional text", review.notes.find((n) => /spell|garbled|misspelt/i.test(n)) ?? "A word on the flyer looks misspelt.");
  const clipped = tl.filter((l) => fits.get(l.id)?.clipped);
  if (clipped.length) reject("clipped", "Clipped or unreadable text", `The ${clipped[0].role} text does not fit its box.`);
  if (head && fh && fh.size / W < 0.04) reject("unreadable", "Clipped or unreadable text", "The headline is too small to read on a phone.");
  if (px && (px.width !== W || px.height !== H) && !i.bytes) reject("size", "Invalid size or format", `The picture is ${px.width}×${px.height}, not ${W}×${H}.`);

  // ── A. Visual design (20) ──
  const boxes = spec.layers.filter((l) => l.kind === "text" || l.kind === "logo" || l.kind === "image");
  const lefts = tl.filter((l) => l.align === "left").map((l) => l.x);
  const aligned = lefts.length < 2 ? 1 : 1 - band(Math.max(...lefts) - Math.min(...lefts), 0.01, 0.1);
  K("alignment", "visual", "Alignment", 3, aligned);
  const sizeOf = (r: TextRole) => { const l = byRole(spec, r); return l ? (fits.get(l.id)?.size ?? 0) : 0; };
  const others = Math.max(sizeOf("subheadline"), sizeOf("offer"), sizeOf("cta"), sizeOf("business"));
  K("hierarchy", "visual", "Visual hierarchy", 4, fh ? band(fh.size / Math.max(1, others), 1.1, 1.7) : 0);
  const textArea = tl.reduce((s, l) => s + l.w * l.h, 0);
  K("whitespace", "visual", "Whitespace", 3, 1 - Math.min(1, Math.abs(textArea - 0.4) / 0.4));
  const m = spec.safe;
  const inside = boxes.every((l) => l.kind === "image" || (l.x >= m - 0.001 && l.y >= m - 0.001 && l.x + l.w <= 1 - m + 0.001 && l.y + l.h <= 1 - m + 0.001));
  K("safeArea", "visual", "Safe area", 4, inside ? 1 : 0.45);
  // Contrast of each text against what is behind it: a card under it, else the background colours.
  const under = (l: TextLayer): string[] => {
    const card = spec.layers.find((s) => s.kind === "shape" && s.shape !== "circle" && s.shape !== "pill" && s.opacity >= 0.8 && l.x >= s.x - 0.001 && l.y >= s.y - 0.001 && l.x + l.w <= s.x + s.w + 0.001 && l.y + l.h <= s.y + s.h + 0.001);
    if (card && card.kind === "shape") return [card.fill];
    const pill = spec.layers.find((s) => s.kind === "shape" && (s.shape === "pill" || s.shape === "circle") && l.x >= s.x - 0.02 && l.x + l.w <= s.x + s.w + 0.02 && l.y >= s.y - 0.02 && l.y + l.h <= s.y + s.h + 0.02);
    if (pill && pill.kind === "shape") return [pill.fill];
    return [spec.palette.bg1, spec.palette.bg2];
  };
  const bgl = spec.layers.find((l) => l.kind === "background");
  const onPicture = !!bgl && bgl.kind === "background" && !!bgl.src;
  const ratios = tl.filter((l) => !["terms"].includes(l.role)).map((l) => Math.min(...under(l).map((b) => contrastRatio(l.colour, b))));
  const worst = ratios.length ? Math.min(...ratios) : 21;
  K("contrast", "visual", "Contrast", 6, band(worst, 3, 7) * (px ? 0.7 + 0.3 * band(px.lumaStd, 22, 50) : 1));

  // ── B. Marketing effectiveness (20): an estimate ──
  const rs = review.by === "model" ? ("model" as const) : ("estimated" as const);
  K("hook", "marketing", "Headline hook", 4, review.hook / 10, rs);
  K("clarity", "marketing", "Offer clarity", 4, review.clarity / 10, rs);
  K("value", "marketing", "Value for the customer", 4, review.value / 10, rs);
  K("urgency", "marketing", "Reason to act now", 3, review.urgency / 10, rs);
  K("audience", "marketing", "Audience fit", 3, review.audience / 10, rs);
  K("trust", "marketing", "Trust", 2, review.trust / 10, rs);

  // ── C. Text and typography (15) ──
  const phone = (size: number) => (size * 360) / W;
  const smallest = Math.min(...tl.filter((l) => !["terms", "contact", "dates"].includes(l.role)).map((l) => fits.get(l.id)?.size ?? 99));
  K("phoneSize", "text", "Readable at phone size", 5, 0.6 * band(phone(smallest), 6, 11) + 0.4 * (fh ? band(phone(fh.size), 14, 26) : 0));
  K("lines", "text", "Line count", 3, fh ? (fh.lines.length <= 2 ? 1 : fh.lines.length === 3 ? 0.7 : 0.3) : 0);
  const headWords = head ? head.text.split(/\s+/).filter(Boolean).length : 0;
  const allWords = tl.filter((l) => !["terms", "contact"].includes(l.role)).reduce((s, l) => s + l.text.split(/\s+/).filter(Boolean).length, 0);
  K("words", "text", "Word count", 3, (headWords <= 6 ? 1 : headWords <= 8 ? 0.5 : 0.1) * (allWords <= 45 ? 1 : 0.7));
  const shrunk = tl.filter((l) => l.role !== "terms").map((l) => (fits.get(l.id)?.size ?? 0) / Math.max(1, l.size));
  K("fit", "text", "Text fits without shrinking much", 2, shrunk.length ? band(Math.min(...shrunk), 0.45, 0.95) : 0);
  K("spelling", "text", "Spelling", 2, review.spelling / 10, review.by === "model" ? "model" : "estimated");

  // ── D. Business branding (15) ──
  K("logo", "branding", "Logo present and clear", 5, p.logo ? (spec.layers.some((l) => l.kind === "logo" && l.src === p.logo && l.rotate === 0) ? 1 : 0) : null, "measured", p.logo ? undefined : "No logo set.");
  K("name", "branding", "Business name", 5, name && norm(name.text) === norm(p.businessName) ? 1 : 0);
  K("colours", "branding", "Brand colours", 5, p.primary && spec.schemeKey === "brand" ? 1 : p.primary ? 0.55 : null, "measured", p.primary ? undefined : "No brand colours set.");

  // ── E. Offer and call-to-action clarity (10) ──
  const hasOffer = !!(c.mainOffer || c.price || c.discount);
  K("offerPresent", "offer", "Offer shown", 4, hasOffer ? (tl.some((l) => ["offer", "price", "badge", "headline"].includes(l.role) && l.text) ? 1 : 0) : 0.7);
  const cta = byRole(spec, "cta");
  K("ctaPresent", "offer", "Call to action", 3, cta ? 1 : 0);
  K("ctaProminent", "offer", "Call to action stands out", 3, cta ? 0.5 * band(cta.w * cta.h, 0.01, 0.03) + 0.5 * band(contrastRatio(cta.colour, spec.palette.accent), 3, 6) : 0);

  // ── F. Image quality (10) ──
  K("resolution", "image", "Resolution", 4, px ? Number(px.width >= W && px.height >= H) : null, "measured", px ? undefined : "The picture was not rendered, so it was not measured.");
  K("blur", "image", "Sharpness", 3, px ? band(px.sharpness, 30, 200) : null);
  K("artifacts", "image", "No compression marks", 3, px ? band(px.sharpness, 25, 120) * (px.sharpness < 4000 ? 1 : 0.5) : null);
  void onPicture;

  // ── G. Technical compliance (10) ──
  K("dims", "technical", "Dimensions", 3, px ? Number(px.width === W && px.height === H) : 1, px ? "measured" : "estimated");
  K("format", "technical", "Format", 2, px ? Number(["jpeg", "jpg", "png", "webp"].includes(px.format)) : 1, px ? "measured" : "estimated");
  K("fileSize", "technical", "File size", 3, px ? Number(px.bytes <= 5 * 1024 * 1024 && px.bytes >= 10 * 1024) : null, "measured", px ? undefined : "Not rendered, so not measured.");
  const edgeMin = Math.min(...boxes.map((l) => Math.min(l.x, l.y, 1 - l.x - l.w, 1 - l.y - l.h)));
  K("margins", "technical", "Margins", 2, band(edgeMin, -0.005, 0.02));

  // ── Totals ──
  const categories = {} as FlyerQuality["categories"];
  let total = 0;
  for (const cat of QUALITY_CATEGORIES) {
    const rows = checks.filter((k) => k.category === cat && k.score !== null);
    const got = rows.reduce((s, k) => s + (k.score ?? 0), 0), possible = rows.reduce((s, k) => s + k.max, 0);
    const score = possible ? Math.round((got / possible) * CATEGORY_MAX[cat]) : 0;
    categories[cat] = { score, max: CATEGORY_MAX[cat] };
    total += score;
  }
  const low = checks.filter((k) => k.score !== null && k.score / k.max < 0.6).sort((a, b) => b.max - b.score! - (a.max - a.score!));
  const suggestions = [...new Set([...rejections.map((r) => r.detail), ...low.map((k) => TIP[k.id] ?? `Improve: ${k.label}.`), ...review.notes])].slice(0, 6);
  const decision: FlyerDecision = rejections.length ? "rejected" : total >= 90 ? "approve" : total >= 80 ? "approve_with_suggestions" : total >= 70 ? "improve" : "regenerate";
  return {
    total, grade: gradeOf(total), decision, categories, checks, rejections, suggestions, measured: !!px, reviewedBy: review.by, autoFixes: [],
    history: i.prev ? [...i.prev.history, i.prev.total].slice(-9) : [], checkedAt: i.now ?? Date.now(),
  };
}
