// The flyer pipeline: validate → words → strategy → background → compose → score each variant on its own → improve or regenerate. Nothing here charges credits or
// saves anything: the routes do that around it, so a failure refunds cleanly. The AI picture is the only paid step.

import type { WorkspaceId } from "@/lib/workspace";
import { makeBackground, aiImagesAvailable, realBgDeps, type BgDeps } from "./background";
import { compose } from "./compose";
import { evaluateAll, type EvalDeps, realEvalDeps } from "./evaluate";
import { planVariants, paletteFor } from "./strategy";
import { writeCopy, realCopyDeps, type CopyDeps } from "./copy";
import { campaignProblem } from "./validate";
import type { FlyerAspect, FlyerProject, FlyerVariant } from "./types";

export interface GenDeps { copy: CopyDeps; bg: BgDeps; eval: EvalDeps; aiOn?: boolean }
export const realGenDeps: GenDeps = { copy: realCopyDeps, bg: realBgDeps, eval: realEvalDeps };

/** Credits one run costs: one per AI picture, none when art is designed or the owner's photo is used. */
export const runUnits = (design: Pick<FlyerProject["design"], "mode" | "variations">, aiOn = aiImagesAvailable()): number => (design.mode === "promotional" && aiOn ? design.variations : 0);

let counter = 0;
const vid = (jobKey: string, i: number) => `fv_${jobKey.slice(-6)}${i}${(counter++).toString(36)}`;

export interface RunResult { variants: FlyerVariant[]; fallbacks: number }

export async function runFlyers(project: FlyerProject, ws: WorkspaceId, jobKey: string, seed = Date.now() % 100000, aspect: FlyerAspect = "landscape", deps: GenDeps = realGenDeps, now = Date.now()): Promise<RunResult> {
  const { profile, campaign, design } = project;
  const problem = campaignProblem(profile, campaign);
  if (problem) throw new Error(problem);
  const plan = planVariants(campaign, design, !!profile.primary, design.variations, seed);
  const copies = await writeCopy(profile, campaign, plan.length, deps.copy);
  const aiOn = deps.aiOn ?? aiImagesAvailable();
  // Three pictures at a time: it keeps one run from flooding the image service.
  const bgs: Awaited<ReturnType<typeof makeBackground>>[] = new Array(plan.length);
  for (let i = 0; i < plan.length; i += 3) await Promise.all(plan.slice(i, i + 3).map(async (_, k) => { bgs[i + k] = await makeBackground(profile, campaign, design, aspect, ws, seed + i + k, deps.bg, aiOn); }));
  const made: FlyerVariant[] = plan.map((pl, i) => ({
    id: vid(jobKey, i), favourite: false, exports: [], note: bgs[i].note, jobKey, createdAt: now + i,
    spec: compose({ profile, campaign, design, copy: copies[i], templateId: pl.template.id, palette: paletteFor(pl.scheme, profile), schemeKey: pl.scheme, aspect, background: bgs[i].bg }),
  }));
  return { variants: await evaluateAll(made, project, deps.eval, now), fallbacks: bgs.filter((b) => b.note).length };
}
