// Runs the Quality Assurance Engine over a set of variants (server only): render each one, measure it, review the words, score it, then give the ones that
// are not good enough a short, capped round of automatic fixes. It never makes a new AI background, so it costs no credits: a thumbnail that is still poor after
// the fixes is reported as "regenerate" and the user (or the "New version" button) decides.

import { estimateReview, reviewVariants, type Review, type ReviewCtx } from "./review";
import { LAYOUTS, PALETTES, contrastRatio } from "./presets";
import { measurePixels, type Pixels } from "./measure";
import { evaluateQuality, scoreFromReport, type QualityCtx } from "./quality";
import { renderBytes } from "./render";
import type { QualityReport, ThumbnailBrief, ThumbnailSpec, ThumbnailVariant } from "./types";

export interface EvalDeps {
  /** The picture of a spec as JPG bytes; null when it cannot be rendered. */
  render: (spec: ThumbnailSpec) => Promise<Buffer | null>;
  review: typeof reviewVariants;
}
export const realEvalDeps: EvalDeps = {
  render: async (spec) => { try { return (await renderBytes(spec, "jpg")).bytes; } catch { return null; } },
  review: reviewVariants,
};

export const MAX_FIX_PASSES = 2;
/** After this long, the rest of a run is only scored, not fixed, so a big run stays inside the route's time limit. */
export const FIX_BUDGET_MS = 40_000;

const qualityCtx = (b: ThumbnailBrief): QualityCtx => ({ title: b.title, description: b.description, niche: b.niche, preset: b.preset, brandKit: b.brandKit, brandPrimary: b.brandPrimary, brandLogo: b.logo });
const reviewCtx = (b: ThumbnailBrief): ReviewCtx => ({ title: b.title, description: b.description, niche: b.niche, language: b.language });

async function measure(spec: ThumbnailSpec, deps: EvalDeps): Promise<Pixels | null> {
  const bytes = await deps.render(spec).catch(() => null);
  if (!bytes) return null;
  try { return await measurePixels(bytes, spec.face && LAYOUTS[spec.layout].face ? LAYOUTS[spec.layout].face : undefined); } catch { return null; }
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const darkBg = (hex: string) => contrastRatio("#FFFFFF", hex) >= contrastRatio("#000000", hex);

/** Fixes a design can take on its own, from what the report found. Returns what it changed (empty when nothing could be done). */
export function improveSpec(input: ThumbnailSpec, report: QualityReport): { spec: ThumbnailSpec; fixes: string[] } {
  const spec = clone(input);
  const fixes: string[] = [];
  const has = (...ids: string[]) => report.defects.some((d) => ids.includes(d.id));

  if (has("fontSize", "readability", "mobile", "hierarchy") && spec.text.scale < 1.25) {
    spec.text.scale = Math.min(1.25, Math.round(spec.text.scale * 1.12 * 100) / 100);
    fixes.push("Made the text larger.");
  }
  if (has("textContrast", "contrast", "readability")) {
    const text = darkBg(spec.palette.bg1) ? "#FFFFFF" : "#111111";
    if (contrastRatio(spec.palette.text, spec.palette.bg1) < 4.5) { spec.palette.text = text; fixes.push("Changed the text colour for stronger contrast."); }
    if (spec.text.strokeWidth < 8) { spec.palette.stroke = text === "#FFFFFF" ? "#000000" : "#FFFFFF"; spec.text.strokeWidth = 8; fixes.push("Added a text outline."); }
  }
  if (has("depth") && !spec.text.shadow) { spec.text.shadow = true; fixes.push("Added a text shadow."); }
  if (has("depth") && spec.text.strokeWidth < 6) { spec.text.strokeWidth = 6; fixes.push("Added a text outline."); }
  if (has("background", "separation", "contrast", "subjectClarity", "depth") && spec.background.darken < 0.6) {
    spec.background.darken = Math.min(0.6, Math.round((spec.background.darken + 0.2) * 100) / 100);
    fixes.push("Darkened the background.");
  }
  if (has("composition", "edgeSafety")) {
    let moved = false;
    for (const b of spec.badges) if (b.x > 0.78 || b.y > 0.8) { b.x = Math.min(b.x, 0.7); b.y = Math.min(b.y, 0.72); moved = true; }
    if (moved) fixes.push("Moved a badge away from the corner.");
  }
  if (has("restraint", "finish") && (spec.badges.length > 1 || (spec.images?.length ?? 0) > 1)) {
    spec.badges = spec.badges.slice(0, 1);
    if (spec.images) spec.images = spec.images.slice(0, 1);
    fixes.push("Removed extra badges and pictures.");
  }
  if (has("textHierarchy") && (!spec.highlight || spec.emphasis === "none")) {
    const w = spec.hook.join(" ").split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length)[0];
    if (w) { spec.highlight = w.replace(/[^\p{L}\p{N}]/gu, ""); spec.emphasis = "box"; fixes.push("Highlighted the key word."); }
  }
  return { spec, fixes };
}

/** The palettes tried, in order, when a design is poor and fixes alone did not get it to 70. */
const FALLBACK_PALETTES = ["contrast", "dark"] as const;

export interface Checked { spec: ThumbnailSpec; quality: QualityReport }

/** Scores one design and, when it does not pass, tries fixes. Keeps the best version found. */
export async function checkOne(spec: ThumbnailSpec, brief: ThumbnailBrief, review: Review, prev: QualityReport | undefined, deps: EvalDeps, canFix: boolean, now = Date.now()): Promise<Checked> {
  const ctx = qualityCtx(brief);
  const score = async (s: ThumbnailSpec) => evaluateQuality(s, ctx, await measure(s, deps), review, prev, now);
  let best: Checked = { spec, quality: await score(spec) };
  if (!canFix || best.quality.decision === "approve") return best;

  const fixes: string[] = [];
  let cur = best;
  for (let pass = 0; pass < MAX_FIX_PASSES && cur.quality.decision !== "approve"; pass++) {
    const next = improveSpec(cur.spec, cur.quality);
    if (!next.fixes.length) break;
    const q = await score(next.spec);
    fixes.push(...next.fixes);
    cur = { spec: next.spec, quality: q };
    if (q.total > best.quality.total) best = { spec: next.spec, quality: { ...q, autoFixes: [...new Set(fixes)] } };
  }
  if (best.quality.total < 70) {
    for (const key of FALLBACK_PALETTES) {
      if (best.spec.paletteKey === key) continue;
      const alt = clone(best.spec);
      alt.paletteKey = key; alt.palette = { ...PALETTES[key] }; delete alt.theme;
      const q = await score(alt);
      if (q.total > best.quality.total) { best = { spec: alt, quality: { ...q, autoFixes: [...new Set([...best.quality.autoFixes, ...fixes, `Switched to the ${key === "contrast" ? "high-contrast" : "dark"} colours.`])] } }; }
      if (best.quality.total >= 70) break;
    }
  }
  return best;
}

/** Scores every variant of a run (and fixes the weak ones). Returns the variants with their report and the matching short score. */
export async function evaluateVariants(variants: ThumbnailVariant[], brief: ThumbnailBrief, deps: EvalDeps = realEvalDeps, now = Date.now()): Promise<ThumbnailVariant[]> {
  if (!variants.length) return variants;
  const items = variants.map((v) => ({ spec: v.spec, angle: v.angle }));
  // A review that fails is not fatal: the built-in rules read the words instead.
  const reviews = await deps.review(items, reviewCtx(brief)).catch(() => items.map((it) => estimateReview(it, reviewCtx(brief))));
  const started = Date.now();
  const out: ThumbnailVariant[] = new Array(variants.length);
  // Three at a time: rendering is the slow part.
  for (let i = 0; i < variants.length; i += 3) {
    await Promise.all(variants.slice(i, i + 3).map(async (v, k) => {
      const idx = i + k;
      try {
        const c = await checkOne(v.spec, brief, reviews[idx], v.quality, deps, Date.now() - started < FIX_BUDGET_MS, now);
        out[idx] = { ...v, spec: c.spec, quality: c.quality, score: scoreFromReport(c.quality) };
      } catch {
        out[idx] = v; // a variant that cannot be checked keeps its quick score
      }
    }));
  }
  return out;
}

/** Re-checks one variant as it is now (after an edit). No automatic fixes: the user is in charge of an edited design. */
export async function recheckVariant(v: ThumbnailVariant, brief: ThumbnailBrief, deps: EvalDeps = realEvalDeps, now = Date.now()): Promise<ThumbnailVariant> {
  const [review] = await deps.review([{ spec: v.spec, angle: v.angle }], reviewCtx(brief));
  const c = await checkOne(v.spec, brief, review, v.quality, deps, false, now);
  return { ...v, quality: c.quality, score: scoreFromReport(c.quality) };
}
