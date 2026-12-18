// Runs the flyer quality engine over variants (server only): render, measure, review the words, score, then act on the decision:
//   90 to 100 approve · 80 to 89 approve with suggestions · 70 to 79 improve once automatically · under 70 regenerate (at most 2 tries, then the best result is
//   kept with its issues) · a mandatory rejection is never approved: it is fixed or regenerated like a poor score, and shown as rejected if it cannot be.
// "Regenerate" here recomposes with another template and colours and the same words and picture, so it costs no credits. Locked layers are never touched.

import { measurePixels, type Pixels } from "@/lib/thumbnails/measure";
import { compose } from "./compose";
import { renderFlyer } from "./export";
import { evaluateFlyer } from "./quality";
import { estimateFlyerReview, reviewFlyers, type FlyerReview } from "./review";
import { paletteFor } from "./strategy";
import { TEMPLATES } from "./templates";
import { ASPECTS, type FlyerProject, type FlyerQuality, type FlyerScheme, type FlyerSpec, type FlyerVariant, type Layer, type TextLayer } from "./types";

export interface EvalDeps { render: (spec: FlyerSpec) => Promise<Buffer | null>; review: typeof reviewFlyers }
export const realEvalDeps: EvalDeps = {
  render: async (spec) => { try { const { w, h } = ASPECTS[spec.aspect]; return (await renderFlyer(spec, { w, h }, "jpg")).bytes; } catch { return null; } },
  review: reviewFlyers,
};

export const MAX_REGEN = 2;
export const FIX_BUDGET_MS = 45_000;
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

async function measure(spec: FlyerSpec, deps: EvalDeps): Promise<Pixels | null> {
  const bytes = await deps.render(spec).catch(() => null);
  if (!bytes) return null;
  try { return await measurePixels(bytes); } catch { return null; }
}

/** Fixes a design can take on its own. Locked layers are left alone. Returns what changed. */
export function improveFlyer(input: FlyerSpec, q: FlyerQuality): { spec: FlyerSpec; fixes: string[] } {
  const spec = clone(input);
  const fixes: string[] = [];
  const weak = (id: string) => q.checks.some((c) => c.id === id && c.score !== null && c.score / c.max < 0.6);
  const free = (l: Layer) => !l.locked;
  if (weak("contrast")) {
    const bg = spec.layers.find((l) => l.kind === "background");
    if (bg && bg.kind === "background" && free(bg) && bg.darken < 0.55) { bg.darken = Math.min(0.55, Math.round((bg.darken + 0.2) * 100) / 100); fixes.push("Darkened the background."); }
  }
  if (weak("phoneSize") || weak("hierarchy")) {
    const h = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "headline");
    if (h && free(h) && h.size < 220) { h.size = Math.round(h.size * 1.12); fixes.push("Made the headline larger."); }
  }
  if (weak("ctaProminent")) {
    const t = spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === "cta");
    if (t && free(t)) { t.size = Math.round(t.size * 1.15); fixes.push("Made the call to action larger."); }
  }
  if (weak("safeArea") || weak("margins")) {
    for (const l of spec.layers) if ((l.kind === "text" || l.kind === "logo") && free(l)) {
      const nx = Math.min(Math.max(l.x, spec.safe), 1 - spec.safe - l.w), ny = Math.min(Math.max(l.y, spec.safe), 1 - spec.safe - l.h);
      if (nx !== l.x || ny !== l.y) { l.x = nx; l.y = ny; fixes.push("Moved a layer inside the safe margin."); }
    }
  }
  return { spec, fixes: [...new Set(fixes)] };
}

const score = (spec: FlyerSpec, project: FlyerProject, review: FlyerReview, prev: FlyerQuality | undefined, deps: EvalDeps, now: number) =>
  measure(spec, deps).then((px) => evaluateFlyer({ spec, profile: project.profile, campaign: project.campaign, px, review, prev, now }));

const rank = (q: FlyerQuality) => (q.rejections.length ? q.total - 100 : q.total);

export interface Checked { spec: FlyerSpec; quality: FlyerQuality }

/** Scores one flyer and acts on the decision. Keeps the best version found. */
export async function checkFlyer(spec: FlyerSpec, project: FlyerProject, review: FlyerReview, prev: FlyerQuality | undefined, deps: EvalDeps, canFix: boolean, now = Date.now()): Promise<Checked> {
  let best: Checked = { spec, quality: await score(spec, project, review, prev, deps, now) };
  if (!canFix || best.quality.decision === "approve" || best.quality.decision === "approve_with_suggestions") return best;
  const fixes: string[] = [];
  // 1. Improve once automatically.
  const next = improveFlyer(spec, best.quality);
  if (next.fixes.length) {
    const q = await score(next.spec, project, review, prev, deps, now);
    if (rank(q) > rank(best.quality)) { fixes.push(...next.fixes); best = { spec: next.spec, quality: { ...q, autoFixes: [...fixes] } }; }
  }
  // 2. Still poor or rejected: recompose with another template and colours (same words, same picture), at most MAX_REGEN times.
  if (best.quality.decision === "regenerate" || best.quality.decision === "rejected") {
    const copy = copyOf(spec);
    const bg = spec.layers.find((l) => l.kind === "background");
    const order = TEMPLATES.filter((t) => t.id !== spec.templateId && t.kinds.includes(project.campaign.type));
    const schemes: FlyerScheme[] = ["contrast", "dark", "light"];
    for (let n = 0; n < MAX_REGEN && n < order.length; n++) {
      if (best.quality.decision !== "regenerate" && best.quality.decision !== "rejected") break;
      const scheme = schemes[n % schemes.length];
      const alt = compose({
        profile: project.profile, campaign: project.campaign, design: project.design, copy, templateId: order[n].id, palette: paletteFor(scheme, project.profile), schemeKey: scheme, aspect: spec.aspect,
        background: bg && bg.kind === "background" ? { src: bg.src, origin: bg.origin, seed: bg.seed } : { src: "", origin: "designed", seed: 1 },
      });
      const q = await score(alt, project, review, prev, deps, now);
      if (rank(q) > rank(best.quality)) best = { spec: alt, quality: { ...q, autoFixes: [...fixes, `Tried the "${order[n].name}" layout in ${scheme} colours.`] } };
    }
  }
  return best;
}

/** The words of a flyer, read back from its layers. */
export function copyOf(spec: FlyerSpec): { headline: string; subheadline: string; cta: string; source: "rules" } {
  const t = (role: TextLayer["role"]) => spec.layers.find((l): l is TextLayer => l.kind === "text" && l.role === role)?.text ?? "";
  return { headline: t("headline"), subheadline: t("subheadline"), cta: t("cta"), source: "rules" };
}

export async function evaluateAll(variants: FlyerVariant[], project: FlyerProject, deps: EvalDeps = realEvalDeps, now = Date.now()): Promise<FlyerVariant[]> {
  if (!variants.length) return variants;
  const reviews = await deps.review(variants, project.profile, project.campaign).catch(() => variants.map((v) => estimateFlyerReview(v.spec, project.profile, project.campaign)));
  const started = Date.now();
  const out: FlyerVariant[] = new Array(variants.length);
  for (let i = 0; i < variants.length; i += 3) {
    await Promise.all(variants.slice(i, i + 3).map(async (v, k) => {
      const idx = i + k;
      try {
        const c = await checkFlyer(v.spec, project, reviews[idx], v.quality, deps, Date.now() - started < FIX_BUDGET_MS, now);
        out[idx] = { ...v, spec: c.spec, quality: c.quality };
      } catch { out[idx] = v; }
    }));
  }
  return out;
}

/** Re-checks one variant as it is now. No automatic changes: the owner is in charge of a design they edited. */
export async function recheckFlyer(v: FlyerVariant, project: FlyerProject, deps: EvalDeps = realEvalDeps, now = Date.now()): Promise<FlyerVariant> {
  const [review] = await deps.review([v], project.profile, project.campaign).catch(() => [estimateFlyerReview(v.spec, project.profile, project.campaign)]);
  const c = await checkFlyer(v.spec, project, review, v.quality, deps, false, now);
  return { ...v, quality: c.quality };
}
