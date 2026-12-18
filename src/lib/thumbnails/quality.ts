// The Thumbnail Quality Assurance Engine: scores one variant out of 100 across six categories and decides whether to approve it, improve it or regenerate it.
//   Visual 25 · Marketing potential 25 · Typography 15 · Subject 15 · Technical 10 · Branding 10
// It is separate from the generator on purpose: the generator makes the picture, this judges it from the layout, the measured pixels (measure.ts) and the creative
// review of the words (review.ts). A check that does not apply (no person in the thumbnail, no logo) or could not be made is left out and the rest of its
// category is scaled up, so a text-only thumbnail is not marked down for having no face. Pure: no files, no network.

import { LAYOUTS, SAFE_ZONE, contrastRatio, presetByKey, type Box } from "./presets";
import { frameOf, layoutText } from "./render-svg";
import { scoreSpec } from "./score";
import type { Pixels } from "./measure";
import type { Review } from "./review";
import {
  CATEGORY_MAX, QUALITY_CATEGORIES, THUMB_H, THUMB_W, dimsOf, MAX_FILE_BYTES,
  type QualityCategory, type QualityDecision, type QualityDefect, type QualityGrade, type QualityParam, type QualityReport, type ThumbnailSpec, type VariantScore,
} from "./types";

export interface QualityCtx {
  title: string; description: string; niche: string;
  preset: string; brandKit: boolean; brandPrimary: string; brandLogo: string;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
/** 0 at `lo`, 1 at `hi`, a straight line between. */
const band = (v: number, lo: number, hi: number) => clamp01((v - lo) / (hi - lo));
const round1 = (n: number) => Math.round(n * 10) / 10;

const hue = (hex: string): { h: number; s: number } => {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return { h: 0, s: 0 };
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: d / (1 - Math.abs(mx + mn - 1) || 1) };
};
const hueGap = (a: string, b: string) => { const x = hue(a), y = hue(b); if (x.s < 0.15 || y.s < 0.15) return 0; const d = Math.abs(x.h - y.h); return Math.min(d, 360 - d); };

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** How the checks word their advice when they lose points. */
const TIP: Record<string, string> = {
  hierarchy: "Make the main words bigger than everything else so one thing is seen first.",
  subjectClarity: "Make the main subject larger and put it on a calmer background.",
  composition: "Move the text, picture and badges apart so they do not cover each other or the bottom-right corner.",
  contrast: "Increase the contrast between the subject and the background (darken the background or change the colours).",
  colourHarmony: "Pick colours that belong together: one background colour family and one bright accent.",
  background: "The background is busy or too bright. Darken or blur it, or use a simpler picture.",
  depth: "Add a text outline or shadow, and darken the background a little, so the subject lifts off it.",
  balance: "The weight sits on one side. Move the subject or text to even it out.",
  sharpness: "The picture looks soft. Use a sharper, higher-resolution image.",
  finish: "Fix the layout warnings listed for this thumbnail.",
  accuracy: "Check the spelling: a word looks wrong or garbled.",
  textRelevance: "The words do not match the video topic. Use words from the title or description.",
  readability: "The words are hard to read on a phone. Use fewer, larger words with strong contrast.",
  font: "Use a bold, simple font with an outline or capitals.",
  fontSize: "Make the text larger: it must be readable at phone size.",
  textContrast: "The text colour is too close to the background. Pick a stronger contrast or add an outline.",
  placement: "The text covers an important picture. Move one of them.",
  textLength: "Shorten the words. Five or fewer read at a glance.",
  textHierarchy: "Highlight one key word so the eye knows where to start.",
  margins: "Text runs too close to the edge or is cut off. Keep it inside the frame.",
  attention: "The first look is weak. Use fewer, bolder words and a stronger emphasis.",
  curiosity: "Add a question or an open loop that makes the viewer want the answer.",
  emotion: "Add a feeling: surprise, urgency or excitement, in the words or the face.",
  value: "Say what the viewer gets from watching.",
  audience: "Speak more directly to the people this video is for.",
  topic: "The subject is not clear at a glance. Use a key word from the title.",
  differentiation: "It looks like many others. Try a bolder colour, a badge or a different layout.",
  motivation: "Give a clearer reason to click.",
  promise: "The thumbnail promises more than the title or description says. Remove the claim or back it up.",
  storytelling: "Add a picture, badge or arrow that suggests what happens in the video.",
  subjectVisible: "Make the person or object the largest thing on the picture, and fully in the frame.",
  emotionSmall: "The feeling does not show at small size. Use a clearer face or a stronger word.",
  separation: "The subject blends into the background. Darken the background or add an outline.",
  eyes: "The face looks soft. Use a sharper photo.",
  proportions: "The person is too large, too small or cut off. Resize and re-centre the photo.",
  resolution: "The picture is smaller than the required size.",
  fileSize: "The file is over 2 MB. Use a simpler background or export as JPG.",
  artifacts: "The picture shows pixelation or compression marks. Use a cleaner source image.",
  cropping: "Something important is cut off at the edge.",
  mobile: "It is not readable at phone size. Use bigger, bolder text and stronger contrast.",
  edgeSafety: "Important content runs to the edge. Pull it inwards.",
  palette: "Use the brand colours.",
  typography: "Use the brand font.",
  logo: "Add the logo, small and clear of the main words.",
  recognisable: "Make the brand easier to recognise: brand colours and a logo.",
  style: "Use a layout that belongs to the chosen style.",
  restraint: "Too many things at once. Keep the text, one picture and one badge.",
};
/** A defect in one of these makes the thumbnail unfit to publish whatever its total is. */
const CRITICAL = new Set(["fontSize", "textContrast", "margins", "fileSize", "resolution", "accuracy", "cropping"]);

export function gradeOf(total: number): QualityGrade { return total >= 90 ? "excellent" : total >= 80 ? "good" : total >= 70 ? "average" : "poor"; }

export function evaluateQuality(spec: ThumbnailSpec, ctx: QualityCtx, px: Pixels | null, review: Review, prev?: QualityReport, now = Date.now()): QualityReport {
  const params: QualityParam[] = [];
  const P = (id: string, category: QualityCategory, label: string, max: number, frac: number | null, source: QualityParam["source"], note?: string) =>
    params.push({ id, category, label, max, score: frac === null ? null : round1(clamp01(frac) * max), source, ...(note ? { note } : {}) });
  const rsrc: QualityParam["source"] = review.by === "model" ? "model" : "estimated";
  const R = (k: keyof Review) => (review[k] as number) / 10;

  // ── What the layout says ──
  const t = layoutText(spec);
  const f = frameOf(spec);
  const cap = t.capHeight / ((f.W * 9) / 16);
  const direct = contrastRatio(spec.palette.text, spec.palette.bg1);
  const outlined = spec.text.strokeWidth >= 6 ? contrastRatio(spec.palette.text, spec.palette.stroke) : 0;
  const tc = Math.max(direct, outlined);
  const left = Math.min(...t.lines.map((l) => l.words[0]?.x ?? t.box.x));
  const right = Math.max(...t.lines.map((l) => { const w = l.words[l.words.length - 1]; return w ? w.x + w.w : t.box.x + t.box.w; }));
  const top = (t.lines[0]?.y ?? t.box.y) - t.size * 0.84;
  const bottom = (t.lines[t.lines.length - 1]?.y ?? t.box.y + t.box.h) + t.size * 0.2;
  const margin = Math.min(left / f.W, (f.W - right) / f.W, top / f.H, (f.H - bottom) / f.H);
  const marginFrac = margin < 0 ? 0 : band(margin, 0, 0.03);
  const textBlock: Box = { x: (left / f.W) * THUMB_W, y: (top / f.H) * THUMB_H, w: ((right - left) / f.W) * THUMB_W, h: ((bottom - top) / f.H) * THUMB_H };
  const def = LAYOUTS[spec.layout];
  const faceBox = spec.face && def.face ? def.face : null;
  const imageBoxes: Box[] = (spec.images ?? []).map((l) => { const w = l.w * THUMB_W; const h = w / (l.ar || 1); return { x: l.x * THUMB_W - w / 2, y: l.y * THUMB_H - h / 2, w, h }; });
  const hitFace = faceBox ? overlaps(textBlock, faceBox) : false;
  const hitImage = imageBoxes.some((b) => overlaps(textBlock, b));
  const sixteenNine = (spec.aspect ?? "16:9") === "16:9";
  const badgeHit = sixteenNine && spec.badges.some((b) => overlaps({ x: b.x * THUMB_W - 80 * b.scale, y: b.y * THUMB_H - 80 * b.scale, w: 160 * b.scale, h: 160 * b.scale }, SAFE_ZONE));
  const elements = 1 + (spec.face ? 1 : 0) + (spec.images?.length ?? 0) + spec.badges.length;
  const wordCount = spec.hook.join(" ").split(/\s+/).filter(Boolean).length;
  const quick = scoreSpec(spec, { title: ctx.title });
  const hasPicture = !!(spec.face || spec.images?.length || spec.background.kind === "image");
  const bgDarken = spec.background.darken;
  const mobile = px ? band(px.mobileStd, 18, 42) : 0.6;

  // ── A. Visual quality (25) ──
  P("hierarchy", "visual", "Visual hierarchy", 3, 0.5 * band(cap, 0.05, 0.12) + 0.3 * (elements <= 3 ? 1 : 0.5) + 0.2 * (px ? band(px.lumaStd, 25, 55) : 0.6), "measured");
  P("subjectClarity", "visual", "Subject clarity", 3, (hasPicture ? 0.7 : 0.55) + 0.3 * mobile, "measured");
  P("composition", "visual", "Composition", 3, 1 - 0.4 * Number(hitFace || hitImage) - 0.3 * Number(badgeHit) - 0.3 * (1 - marginFrac), "measured");
  P("contrast", "visual", "Contrast", 3, px ? 0.6 * band(px.lumaStd, 25, 55) + 0.4 * band(tc, 3, 7) : band(tc, 3, 7), "measured");
  const harmony = (hueGap(spec.palette.bg1, spec.palette.bg2) <= 70 ? 1 : hueGap(spec.palette.bg1, spec.palette.bg2) <= 150 ? 0.7 : 0.45) * (contrastRatio(spec.palette.accent, spec.palette.bg1) >= 3 ? 1 : 0.75);
  P("colourHarmony", "visual", "Colour harmony", 2, harmony, "measured");
  P("background", "visual", "Background quality", 3, spec.background.kind === "designed" ? 0.95 : px ? clamp01(1 - 0.7 * band(px.edgeDensity, 0.1, 0.28) + (bgDarken >= 0.25 ? 0.15 : 0)) : 0.7, "measured");
  P("depth", "visual", "Depth and dimension", 2, 0.2 + 0.25 * Number(spec.text.shadow) + 0.25 * Number(spec.text.strokeWidth >= 6) + 0.15 * Number(bgDarken > 0 || spec.background.kind === "designed") + 0.15 * Number(!!spec.face || !!spec.images?.length), "measured");
  P("balance", "visual", "Visual balance", 2, px ? 1 - 0.8 * band(Math.abs(px.balance), 0.35, 0.8) : 0.7, "measured");
  P("sharpness", "visual", "Image sharpness", 2, px ? band(px.sharpness, 30, 200) : null, "measured", px ? undefined : "The picture was not rendered, so sharpness was not measured.");
  P("finish", "visual", "Professional finish", 2, band(quick.total, 50, 95), "measured");

  // ── B. Marketing and click potential (25): an estimate of creative quality ──
  P("attention", "marketing", "Attention hook", 3, R("attention"), rsrc);
  P("curiosity", "marketing", "Curiosity gap", 3, R("curiosity"), rsrc);
  P("emotion", "marketing", "Emotional appeal", 3, R("emotion"), rsrc);
  P("value", "marketing", "Value proposition", 3, R("value"), rsrc);
  P("audience", "marketing", "Audience relevance", 2, R("audience"), rsrc);
  P("topic", "marketing", "Topic clarity", 3, R("topic"), rsrc);
  P("differentiation", "marketing", "Differentiation", 2, R("differentiation"), rsrc);
  P("motivation", "marketing", "Click motivation", 2, R("motivation"), rsrc);
  P("promise", "marketing", "Promise alignment", 2, R("promise"), rsrc);
  P("storytelling", "marketing", "Visual storytelling", 2, R("storytelling"), rsrc);

  // ── C. Text and typography (15) ──
  P("accuracy", "text", "Text accuracy", 2, R("spelling"), rsrc);
  P("textRelevance", "text", "Text relevance", 2, R("relevance"), rsrc);
  P("readability", "text", "Text readability", 2, 0.4 * band(cap, 0.06, 0.11) + 0.4 * band(tc, 3, 6) + 0.2 * mobile, "measured");
  P("font", "text", "Font selection", 1, 0.6 + 0.2 * Number(def.maxSize >= 150) + 0.2 * Number(spec.text.upper || spec.text.strokeWidth >= 6), "measured");
  P("fontSize", "text", "Font size", 2, band(cap, 0.06, 0.12), "measured");
  P("textContrast", "text", "Text contrast", 2, band(tc, 3, 7), "measured");
  P("placement", "text", "Text placement", 1, hitFace || hitImage ? 0.3 : 1, "measured");
  P("textLength", "text", "Text length", 1, wordCount <= 4 ? 1 : wordCount === 5 ? 0.85 : wordCount <= 7 ? 0.5 : 0.1, "measured");
  P("textHierarchy", "text", "Text hierarchy", 1, spec.highlight && spec.emphasis !== "none" ? 1 : 0.55, "measured");
  P("margins", "text", "Safe margins", 1, marginFrac, "measured");

  // ── D. Subject and emotional appeal (15) ──
  const faceOk = spec.face ? spec.face.scale >= 0.7 && spec.face.scale <= 1.5 && Math.abs(spec.face.offsetY) <= 0.3 : true;
  P("subjectVisible", "subject", "Main subject noticeable", 3, spec.face ? (faceOk ? 1 : 0.5) : 0.4 * band(cap, 0.06, 0.14) + 0.3 * Number(hasPicture) + 0.3 * mobile, "measured");
  P("emotionSmall", "subject", "Emotion at small size", 3, 0.7 * R("emotion") + 0.3 * mobile, rsrc);
  P("separation", "subject", "Background separation", 2, (px ? 0.6 * band(px.lumaStd, 22, 50) : 0.36) + 0.4 * (bgDarken > 0 || spec.text.strokeWidth >= 6 ? 1 : 0.4), "measured");
  if (spec.face) {
    P("expression", "subject", "Facial expression matches the topic", 3, null, "estimated", "Needs a visual review: not checked.");
    P("eyes", "subject", "Eyes sharp and clear", 2, px && px.faceSharpness !== null ? band(px.faceSharpness, 40, 200) : null, "measured", px ? undefined : "Not rendered, so not measured.");
    P("proportions", "subject", "Natural proportions", 2, faceOk ? 1 : 0.4, "measured", "Size and position only: distortion needs a visual review.");
    P("hands", "subject", "No distorted or duplicated body parts", 2, null, "estimated", "Needs a visual review: not checked.");
    P("lighting", "subject", "Natural lighting", 1, null, "estimated", "Needs a visual review: not checked.");
  }

  // ── E. Technical quality (10) ──
  const want = dimsOf(spec);
  P("aspect", "technical", "Aspect ratio", 1, null, "measured", sixteenNine ? undefined : "Made for a non-YouTube shape: not judged against 16:9.");
  if (sixteenNine) params[params.length - 1].score = 1;
  P("resolution", "technical", "Resolution", 1, px ? Number(px.width >= want.w && px.height >= want.h) : 1, px ? "measured" : "estimated");
  P("format", "technical", "Image format", 1, px ? Number(["jpeg", "jpg", "png", "webp"].includes(px.format)) : 1, px ? "measured" : "estimated");
  P("fileSize", "technical", "File size", 1, px ? Number(px.bytes <= MAX_FILE_BYTES) : null, "measured", px ? undefined : "Not rendered, so not measured.");
  P("colourSpace", "technical", "Colour space (sRGB)", 1, px ? (px.space === "srgb" ? 1 : px.space === "b-w" ? 0.8 : 0.5) : null, "measured");
  P("artifacts", "technical", "No pixelation or artefacts", 1, px ? band(px.sharpness, 25, 120) * Number(px.sharpness < 4000 ? 1 : 0.5) : null, "measured");
  P("cropping", "technical", "No cut-off faces or objects", 1, Math.min(marginFrac > 0 ? 1 : 0, faceOk ? 1 : 0.4), "measured");
  P("mobile", "technical", "Mobile preview", 2, 0.5 * band(cap, 0.06, 0.11) + 0.5 * mobile, "measured");
  P("edgeSafety", "technical", "Edge safety", 1, px ? 1 - band(px.edgeRatio, 1.4, 2.6) : marginFrac, "measured");

  // ── F. Branding (10) ──
  const preset = presetByKey(ctx.preset);
  const brandSet = !!ctx.brandPrimary;
  P("palette", "brand", "Brand colour palette", 3, ctx.brandKit && brandSet ? (spec.paletteKey === "brand" ? 1 : 0.5) : 0.85, "measured", ctx.brandKit && brandSet ? undefined : "No brand colours set: judged on how consistent the palette is.");
  P("typography", "brand", "Consistent typography", 2, spec.font === preset.font ? 1 : 0.6, "measured");
  P("logo", "brand", "Logo placement", 2, ctx.brandKit && ctx.brandLogo ? (spec.logo ? 1 : 0.2) : null, "measured", ctx.brandKit && ctx.brandLogo ? undefined : "No logo set.");
  P("recognisable", "brand", "Recognisable identity", 1, ctx.brandKit ? (spec.paletteKey === "brand" && spec.logo ? 1 : 0.6) : null, "measured");
  P("style", "brand", "Consistent visual style", 1, preset.layouts.includes(spec.layout) ? 1 : 0.6, "measured");
  P("restraint", "brand", "Branding does not compete with the hook", 1, elements <= 3 ? 1 : 0.5, "measured");

  // ── Totals ──
  const categories = {} as QualityReport["categories"];
  let total = 0;
  for (const c of QUALITY_CATEGORIES) {
    const rows = params.filter((p) => p.category === c && p.score !== null);
    const got = rows.reduce((s, p) => s + (p.score ?? 0), 0);
    const possible = rows.reduce((s, p) => s + p.max, 0);
    const score = possible ? Math.round((got / possible) * CATEGORY_MAX[c]) : 0;
    categories[c] = { score, max: CATEGORY_MAX[c] };
    total += score;
  }

  // ── Defects, advice and the decision ──
  const defects: QualityDefect[] = params
    .filter((p) => p.score !== null && p.score / p.max < 0.6)
    .map((p): QualityDefect & { lost: number } => {
      const frac = (p.score ?? 0) / p.max;
      return { id: p.id, category: p.category, label: p.label, severity: CRITICAL.has(p.id) && frac < 0.5 ? "critical" : frac < 0.4 ? "major" : "minor", tip: TIP[p.id] ?? "Improve this.", lost: p.max - (p.score ?? 0) };
    })
    .sort((a, b) => b.lost - a.lost)
    .map(({ lost: _lost, ...d }) => d);
  const suggestions = [...new Set([...defects.map((d) => d.tip), ...review.notes])].slice(0, 5);
  const grade = gradeOf(total);
  const critical = defects.some((d) => d.severity === "critical");
  const decision: QualityDecision = total < 70 ? "regenerate" : total >= 80 && !critical ? "approve" : "improve";

  return {
    total, grade, decision, categories, params, defects, suggestions,
    measured: !!px, reviewedBy: review.by, autoFixes: [],
    history: prev ? [...prev.history, prev.total].slice(-9) : [], checkedAt: now,
  };
}

/** The short score the cards and the editor already show, kept in step with the report. */
export function scoreFromReport(q: QualityReport): VariantScore {
  return { total: q.total, checks: q.defects.map((d) => ({ id: d.id, level: d.severity === "minor" ? "warn" : d.severity === "major" ? "warn" : "fail", tip: d.tip })) };
}
