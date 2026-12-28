// VSL, Agent 2: turns the script into the scenes of the video. Pure (no I/O), so what is shown with every spoken line can be tested.
// A problem is shown on the real audit report while the presenter says what it is and why it hurts. The fix and the benefits are shown on the service's
// own card (drawn by cards.ts), or on the report again when no service covers the problem.

import { ANCHOR_PLAN, ANCHOR_PROPOSAL, ANCHOR_SCORE } from "./anchors";
import type { Offer } from "./offers";
import type { VslScript } from "./script";

export type Visual = { kind: "audit"; anchor: string } | { kind: "service"; offerId: string; fallback: string };
export interface Scene { id: string; text: string; visual: Visual }

const join = (...p: string[]): string => p.filter(Boolean).join(" ");

export function planScenes(script: VslScript, offers: Offer[]): Scene[] {
  const scenes: Scene[] = [
    { id: "intro", text: script.intro, visual: { kind: "audit", anchor: ANCHOR_SCORE } },
    { id: "overview", text: script.overview, visual: { kind: "audit", anchor: ANCHOR_SCORE } },
  ];
  for (const s of script.segments) {
    scenes.push({ id: `${s.id}-problem`, text: join(s.problem, s.impact), visual: { kind: "audit", anchor: s.anchor } });
    const fix = join(s.solution, s.benefits);
    if (fix) scenes.push({ id: `${s.id}-fix`, text: fix, visual: s.offerId && offers.some((o) => o.id === s.offerId) ? { kind: "service", offerId: s.offerId, fallback: s.anchor } : { kind: "audit", anchor: s.anchor } });
  }
  scenes.push({ id: "closing", text: script.closing, visual: { kind: "audit", anchor: ANCHOR_PROPOSAL } });
  return scenes.filter((s) => s.text.trim());
}

/** Every element of the report the scenes need a picture of (the closing falls back to the plan, then the top). */
export function anchorsNeeded(scenes: Scene[]): string[] {
  const out = new Set<string>([ANCHOR_SCORE, ANCHOR_PLAN]);
  for (const s of scenes) out.add(s.visual.kind === "audit" ? s.visual.anchor : s.visual.fallback);
  return [...out];
}

/** The picture that was taken for an anchor, or a stand-in when the report has no such element: its plan, then its top. */
export function pickShot(shots: Map<string, Buffer>, anchor: string): Buffer | null {
  return shots.get(anchor) ?? shots.get(ANCHOR_PLAN) ?? shots.get(ANCHOR_SCORE) ?? null;
}

/** Whole minutes the video is charged for: its spoken length plus the end card, rounded up, at least one. */
export const chargedMinutes = (totalSeconds: number): number => Math.max(1, Math.ceil((totalSeconds + 3) / 60));
