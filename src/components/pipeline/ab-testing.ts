// Voice plan §20 — A/B experiments over a single voice setting (denoising,
// end-of-turn wait, max tokens, LLM model).
//
// Design stance: this module never fabricates results. Every number it reports is
// computed from measured `VoiceCallSession` records attributed to a variant
// (`abExperimentId` / `abVariantId`). Trials come from the app's call execution
// path (today the built-in test-call executor, later the provider adapter's
// `placeCall` + webhook telemetry); the analysis below is transport-agnostic and
// production-grade: median/p95 summaries and a two-sided Mann-Whitney U test with
// tie and continuity correction. No verdict is issued below the sample target or
// without significance and a minimum effect size.

import type { AbExperiment, AbPrimaryMetric, AbVariant, AgentConfig, VoiceCallSession } from "./types";
import { LLM_MODELS, modelOf } from "./voice-adapters";

export type VoiceSetup = AgentConfig["voiceSetup"];

// ─── Variable catalog (§18.1 ab-test options) ────────────────────────────────

export interface AbVariableSpec {
  key: AbExperiment["variable"];
  label: string;
  hint: string;
  primaryMetric: AbPrimaryMetric;
  lowerIsBetter: boolean;
  /** Builds the A (current) and B (single change) variants for a config. */
  variants: (v: VoiceSetup) => [AbVariant, AbVariant];
}

const AB_KEYS: AbExperiment["variable"][] = ["backgroundDenoising", "endOfTurnWaitMs", "maxTokens", "llmModel"];

export const AB_VARIABLES: Record<AbExperiment["variable"], AbVariableSpec> = {
  backgroundDenoising: {
    key: "backgroundDenoising",
    label: "Background denoising",
    hint: "Compare transcript accuracy with noise filtering on vs off (§12.2).",
    primaryMetric: "sttConfidence",
    lowerIsBetter: false,
    variants: (v) => [
      { id: "a", label: v.backgroundDenoising ? "Denoising on" : "Denoising off", patch: { backgroundDenoising: v.backgroundDenoising } },
      { id: "b", label: v.backgroundDenoising ? "Denoising off" : "Denoising on", patch: { backgroundDenoising: !v.backgroundDenoising } },
    ],
  },
  endOfTurnWaitMs: {
    key: "endOfTurnWaitMs",
    label: "End-of-turn wait",
    hint: "Compare turn latency for the current wait vs the opposite preset (§12.1).",
    primaryMetric: "turnLatency",
    lowerIsBetter: true,
    variants: (v) => [
      { id: "a", label: `Wait ${v.endOfTurnWaitMs} ms`, patch: { endOfTurnWaitMs: v.endOfTurnWaitMs } },
      {
        id: "b",
        label: `Wait ${v.endOfTurnWaitMs <= 600 ? 900 : 400} ms`,
        patch: { endOfTurnWaitMs: v.endOfTurnWaitMs <= 600 ? 900 : 400 },
      },
    ],
  },
  maxTokens: {
    key: "maxTokens",
    label: "Max output tokens",
    hint: "Compare turn latency for shorter vs longer answers (§10.2).",
    primaryMetric: "turnLatency",
    lowerIsBetter: true,
    variants: (v) => [
      { id: "a", label: `${v.maxTokens} tokens`, patch: { maxTokens: v.maxTokens } },
      {
        id: "b",
        label: `${v.maxTokens > 250 ? 150 : 400} tokens`,
        patch: { maxTokens: v.maxTokens > 250 ? 150 : 400 },
      },
    ],
  },
  llmModel: {
    key: "llmModel",
    label: "LLM model",
    hint: "Compare the current model against the fallback / a fast alternative (§10.1).",
    primaryMetric: "turnLatency",
    lowerIsBetter: true,
    variants: (v) => {
      const current = modelOf(v.llmModel)?.label ?? v.llmModel;
      const alternative =
        v.fallbackModel && v.fallbackModel !== v.llmModel && modelOf(v.fallbackModel)
          ? v.fallbackModel
          : (LLM_MODELS.find((m) => `${m.provider}/${m.modelId}` !== v.llmModel && m.status !== "deprecated")?.modelId ?? v.llmModel);
      const altLabel = modelOf(alternative)?.label ?? alternative;
      return [
        { id: "a", label: current, patch: { llmModel: v.llmModel } },
        { id: "b", label: altLabel, patch: { llmModel: alternative } },
      ];
    },
  },
};

export function abVariableList(): AbVariableSpec[] {
  return AB_KEYS.map((k) => AB_VARIABLES[k]);
}

/**
 * §20 safety rail — exactly one variable may differ between the two variants,
 * so any measured effect is attributable to that change alone.
 */
export function singleVariableGuard(a: AbVariant, b: AbVariant): { ok: boolean; message: string } {
  const keys = new Set([...Object.keys(a.patch), ...Object.keys(b.patch)]);
  const differing = [...keys].filter((k) => JSON.stringify(a.patch[k as keyof VoiceSetup]) !== JSON.stringify(b.patch[k as keyof VoiceSetup]));
  if (differing.length === 0) return { ok: false, message: "The variants are identical — nothing to measure." };
  if (differing.length > 1) return { ok: false, message: `Variants differ in ${differing.length} settings (${differing.join(", ")}); vary one at a time.` };
  return { ok: true, message: `Measuring ${differing[0]}` };
}

/** Full config used for a trial in this variant. */
export function variantConfig(config: AgentConfig, variant: AbVariant): AgentConfig {
  return { ...config, voiceSetup: { ...config.voiceSetup, ...variant.patch } };
}

// ─── Measurement (from recorded calls only) ──────────────────────────────────

export interface AbVariantStats {
  /** Calls with a measurable value for the primary metric. */
  n: number;
  latencyMeanMs: number;
  latencyMedianMs: number;
  latencyP95Ms: number;
  sttConfidenceMean: number | null;
  interruptions: number;
  costMean: number;
}

export function variantSessions(sessions: VoiceCallSession[], experimentId: string, variantId: string): VoiceCallSession[] {
  return sessions.filter((s) => s.abExperimentId === experimentId && s.abVariantId === variantId);
}

/** Per-call value for the primary metric; calls without the measurement are excluded. */
export function metricSamples(sessions: VoiceCallSession[], metric: AbPrimaryMetric): number[] {
  const out: number[] = [];
  for (const s of sessions) {
    if (metric === "turnLatency") {
      const agentTurns = s.turns.filter((t) => t.speaker === "agent");
      const value = agentTurns.length
        ? agentTurns.reduce((sum, t) => sum + t.totalMs, 0) / agentTurns.length
        : s.latency.p50Ms;
      if (Number.isFinite(value) && value > 0) out.push(value);
    } else {
      const userTurns = s.turns.filter((t) => t.speaker === "user");
      if (!userTurns.length) continue;
      const value = userTurns.reduce((sum, t) => sum + t.confidence, 0) / userTurns.length;
      if (Number.isFinite(value)) out.push(value);
    }
  }
  return out;
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((x, y) => x - y);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Linear-interpolation percentile (same method as common analytics tools). */
export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((x, y) => x - y);
  const idx = (s.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

export function summarizeVariant(sessions: VoiceCallSession[]): AbVariantStats {
  const latencies = metricSamples(sessions, "turnLatency");
  const confidences = metricSamples(sessions, "sttConfidence");
  return {
    n: sessions.length,
    latencyMeanMs: latencies.length ? Math.round(latencies.reduce((s, x) => s + x, 0) / latencies.length) : 0,
    latencyMedianMs: Math.round(median(latencies)),
    latencyP95Ms: Math.round(percentile(latencies, 0.95)),
    sttConfidenceMean: confidences.length ? Math.round((confidences.reduce((s, x) => s + x, 0) / confidences.length) * 1000) / 1000 : null,
    interruptions: sessions.filter((s) => s.turns.some((t) => t.interrupted)).length,
    costMean: sessions.length ? Math.round((sessions.reduce((s, c) => s + c.costTotal, 0) / sessions.length) * 100) / 100 : 0,
  };
}

// ─── Statistics ──────────────────────────────────────────────────────────────

/** Normal CDF via the Abramowitz & Stegun 7.1.26 error-function approximation. */
export function normalCdf(z: number): number {
  if (z === 0) return 0.5; // exact — the polynomial approximation is off by ~1e-9 at zero
  const x = z / Math.SQRT2;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
  const erf = sign * (1 - poly * Math.exp(-ax * ax));
  return Math.min(1, Math.max(0, 0.5 * (1 + erf)));
}

export interface MannWhitneyResult {
  u: number;
  z: number;
  /** Two-sided p-value (normal approximation with continuity and tie correction). */
  p: number;
}

/**
 * Two-sided Mann-Whitney U test — rank-based, so it tolerates the skewed latency
 * distributions and small per-variant samples typical of voice measurements.
 */
export function mannWhitneyU(a: number[], b: number[]): MannWhitneyResult {
  const n1 = a.length;
  const n2 = b.length;
  if (!n1 || !n2) return { u: 0, z: 0, p: 1 };
  const all = [...a.map((v) => ({ v, from: 1 })), ...b.map((v) => ({ v, from: 2 }))].sort((x, y) => x.v - y.v);
  const ranks = new Array<number>(all.length);
  let tieTerm = 0;
  for (let i = 0; i < all.length; ) {
    let j = i;
    while (j + 1 < all.length && all[j + 1].v === all[i].v) j++;
    const avgRank = (i + j + 2) / 2; // 1-based average rank across the tie group
    for (let k = i; k <= j; k++) ranks[k] = avgRank;
    const t = j - i + 1;
    tieTerm += t * t * t - t;
    i = j + 1;
  }
  let r1 = 0;
  for (let i = 0; i < all.length; i++) if (all[i].from === 1) r1 += ranks[i];
  const u1 = r1 - (n1 * (n1 + 1)) / 2;
  const n = n1 + n2;
  const mu = (n1 * n2) / 2;
  const sigmaSq = ((n1 * n2) / 12) * (n + 1 - tieTerm / (n * (n - 1)));
  if (sigmaSq <= 0) return { u: u1, z: 0, p: 1 };
  const diff = u1 - mu;
  const z = (Math.sign(diff) * Math.max(0, Math.abs(diff) - 0.5)) / Math.sqrt(sigmaSq);
  return { u: u1, z, p: Math.min(1, 2 * (1 - normalCdf(Math.abs(z)))) };
}

// ─── Verdict (§20) ───────────────────────────────────────────────────────────

export interface AbVerdict {
  winner: "a" | "b" | null;
  pValue: number;
  /** Relative change of the primary metric, B compared with A (percent). */
  effectPct: number;
  sufficient: boolean;
  reason: string;
  stats: { a: AbVariantStats; b: AbVariantStats };
  samples: { a: number[]; b: number[] };
}

/**
 * Production rules: no verdict below the sample target, none without statistical
 * significance at `alpha`, and none for effects smaller than `minEffectPct`.
 */
export function judgeExperiment(experiment: AbExperiment, sessions: VoiceCallSession[]): AbVerdict {
  const aSessions = variantSessions(sessions, experiment.id, "a");
  const bSessions = variantSessions(sessions, experiment.id, "b");
  const stats = { a: summarizeVariant(aSessions), b: summarizeVariant(bSessions) };
  const samples = {
    a: metricSamples(aSessions, experiment.primaryMetric),
    b: metricSamples(bSessions, experiment.primaryMetric),
  };
  const verdict: AbVerdict = {
    winner: null,
    pValue: 1,
    effectPct: 0,
    sufficient: false,
    reason: "",
    stats,
    samples,
  };

  const missing = Math.max(0, experiment.sampleTarget - samples.a.length, experiment.sampleTarget - samples.b.length);
  if (missing > 0) {
    verdict.reason = `Collect ${missing} more measured call(s) per variant before judging (target ${experiment.sampleTarget}).`;
    return verdict;
  }
  verdict.sufficient = true;

  const mw = mannWhitneyU(samples.a, samples.b);
  verdict.pValue = Math.round(mw.p * 10000) / 10000;
  const medA = median(samples.a);
  const medB = median(samples.b);
  verdict.effectPct = medA !== 0 ? Math.round(((medB - medA) / medA) * 1000) / 10 : 0;

  if (mw.p >= experiment.alpha) {
    verdict.reason = `No significant difference (p=${verdict.pValue} ≥ ${experiment.alpha}) — the variants perform alike.`;
    return verdict;
  }
  const improvementPct = experiment.lowerIsBetter ? -verdict.effectPct : verdict.effectPct;
  if (Math.abs(verdict.effectPct) < experiment.minEffectPct) {
    verdict.reason = `Significant but tiny: ${Math.abs(verdict.effectPct)}% is below the ${experiment.minEffectPct}% worth acting on.`;
    return verdict;
  }
  verdict.winner = improvementPct > 0 ? "b" : "a";
  const winnerLabel = experiment.variants[verdict.winner === "a" ? 0 : 1].label;
  verdict.reason =
    verdict.winner === "b"
      ? `“${winnerLabel}” improves ${experiment.primaryMetric} by ${Math.abs(verdict.effectPct)}% (p=${verdict.pValue}).`
      : `The current setting “${winnerLabel}” is ${Math.abs(verdict.effectPct)}% better on ${experiment.primaryMetric} (p=${verdict.pValue}) — keep it.`;
  return verdict;
}

/** Patch the winner applies to the live draft (single variable). */
export function winnerPatch(experiment: AbExperiment): Partial<VoiceSetup> {
  const variant = experiment.variants[experiment.winner === "b" ? 1 : 0];
  return variant.patch;
}

/** §20 — default experiment parameters (overridable per experiment). */
export const AB_DEFAULTS = { sampleTarget: 5, alpha: 0.05, minEffectPct: 5 };
