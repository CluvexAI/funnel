// Starting a run: one job per click, identified by an idempotency key. The AI pictures are charged once per key, before the work, and returned if it fails, so a
// retry of the same key never charges twice. The route starts this in the background (Next.js after()) and the page polls the flyer until its status changes.

import { metered } from "@/lib/credits/meter";
import type { WorkspaceId } from "@/lib/workspace";
import { aiImagesAvailable, makeBackground } from "./background";
import { compose } from "./compose";
import { copyOf, evaluateAll } from "./evaluate";
import { realGenDeps, runFlyers, runUnits, type GenDeps } from "./generate";
import { changeFlyer, addVariants, prune, readFlyer } from "./store";
import type { FlyerAspect } from "./types";

export const STALE_JOB_MS = 4 * 60_000;

/** Marks the flyer "generating" for this key. false = a fresh run is already going (or this key already finished). */
export function claimJob(portalId: string, id: string, key: string, now = Date.now()): boolean {
  let claimed = false;
  changeFlyer(portalId, id, null, (p) => {
    if (p.job && p.job.key !== key && now - p.job.at < STALE_JOB_MS) return false;
    if (p.job?.key === key && p.status === "generating" && now - p.job.at < STALE_JOB_MS) return false;
    if (p.variants.some((v) => v.jobKey === key)) return false;
    p.job = { key, at: now }; p.status = "generating"; delete p.error; claimed = true;
  }, undefined, now);
  return claimed;
}

export async function runJob(portalId: string, id: string, key: string, ws: WorkspaceId, opts: { seed?: number; aspect?: FlyerAspect; deps?: GenDeps; now?: number } = {}): Promise<{ ok: boolean; error?: string }> {
  const project = readFlyer(portalId, id);
  if (!project) return { ok: false, error: "That flyer is gone." };
  const deps = opts.deps ?? realGenDeps;
  const units = runUnits(project.design, deps.aiOn);
  const fail = (msg: string) => { changeFlyer(portalId, id, null, (p) => { p.status = p.variants.length ? "ready" : "failed"; p.error = msg; delete p.job; }); return { ok: false, error: msg }; };
  try {
    const run = () => runFlyers(project, ws, key, opts.seed, opts.aspect ?? "landscape", deps, opts.now);
    const already = project.charged.includes(key);
    const m = units > 0 && !already ? await metered(ws, "flyer-ai", run, { units }) : ({ ok: true as const, value: await run() });
    if (!m.ok) return fail(m.error);
    if (units > 0 && !already) changeFlyer(portalId, id, null, (p) => { p.charged = [...p.charged, key].slice(-50); });
    const saved = addVariants(portalId, id, m.value.variants, opts.now);
    return saved.ok ? { ok: true } : { ok: false, error: "That flyer is gone." };
  } catch (e) {
    return fail(e instanceof Error && e.message.length < 160 ? e.message : "The flyers could not be made. Any credits were returned. Try again.");
  }
}

/** One variation again, as a new variation: the same words and template, in another shape (`aspect`) or on a new picture (`newBackground`, one credit when it is AI art). */
export async function restyleVariant(portalId: string, id: string, vid: string, ws: WorkspaceId, opts: { aspect?: FlyerAspect; newBackground?: boolean; key: string; deps?: GenDeps; now?: number }): Promise<{ ok: true; variantId: string } | { ok: false; error: string }> {
  const project = readFlyer(portalId, id);
  const src = project?.variants.find((v) => v.id === vid);
  if (!project || !src) return { ok: false, error: "That flyer is gone." };
  if (project.variants.some((v) => v.jobKey === opts.key)) return { ok: true, variantId: project.variants.find((v) => v.jobKey === opts.key)!.id };
  const deps = opts.deps ?? realGenDeps;
  const now = opts.now ?? Date.now();
  const aspect = opts.aspect ?? src.spec.aspect;
  const aiOn = deps.aiOn ?? aiImagesAvailable();
  const paid = !!opts.newBackground && project.design.mode === "promotional" && aiOn;
  const run = async () => {
    const old = src.spec.layers.find((l) => l.kind === "background");
    const bg = opts.newBackground || !old || old.kind !== "background"
      ? await makeBackground(project.profile, project.campaign, project.design, aspect, ws, Math.floor(now % 100000), deps.bg, aiOn)
      : { bg: { src: old.src, origin: old.origin, seed: old.seed }, note: src.note };
    const spec = compose({ profile: project.profile, campaign: project.campaign, design: project.design, copy: copyOf(src.spec), templateId: src.spec.templateId, palette: src.spec.palette, schemeKey: src.spec.schemeKey, aspect, background: bg.bg });
    const [made] = await evaluateAll([{ id: `fv_${now.toString(36)}`, favourite: false, exports: [], note: bg.note, jobKey: opts.key, createdAt: now, spec }], project, deps.eval, now);
    return made;
  };
  try {
    const m = paid ? await metered(ws, "flyer-ai", run, { units: 1 }) : ({ ok: true as const, value: await run() });
    if (!m.ok) return { ok: false, error: m.error };
    const saved = changeFlyer(portalId, id, null, (p) => { p.variants = prune([...p.variants, m.value]); }, { action: "flyer.regenerated", after: { from: vid, aspect, newBackground: !!opts.newBackground } }, now);
    return saved.ok ? { ok: true, variantId: m.value.id } : { ok: false, error: "That flyer is gone." };
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message.length < 160 ? e.message : "The new version could not be made. Any credit was returned." };
  }
}
