// Voice plan §20 — A/B experiments: statistics, single-variable guard, verdict
// rules and the store lifecycle. The engine must never invent results: every
// number comes from recorded call sessions attributed to a variant.

import { describe, expect, it } from "vitest";
import {
  AB_DEFAULTS,
  AB_VARIABLES,
  abVariableList,
  judgeExperiment,
  mannWhitneyU,
  median,
  metricSamples,
  normalCdf,
  percentile,
  singleVariableGuard,
  summarizeVariant,
  variantConfig,
  winnerPatch,
} from "../ab-testing";
import {
  abExperimentsOf,
  agentConfigOf,
  applyAbWinner,
  createAbExperiment,
  createPipeline,
  recordVoiceCall,
} from "../store";
import { initAgentConfig } from "../agent";
import type { AbExperiment, VoiceCallSession } from "../types";

function scene() {
  const pipeline = createPipeline(`AB ${Math.random().toString(36).slice(2)}`);
  initAgentConfig(pipeline.id);
  return { pipeline, config: agentConfigOf(pipeline.id)! };
}

/** A measured call: one agent turn (latency) and one user turn (STT confidence). */
function trial(args: {
  pipelineId: string;
  experimentId: string;
  variantId: "a" | "b";
  turnMs: number;
  confidence: number;
  cost?: number;
}): VoiceCallSession {
  const now = Date.now();
  return {
    id: `call_${Math.random().toString(36).slice(2)}`,
    pipelineId: args.pipelineId,
    agentConfigId: "ag_test",
    configVersion: 1,
    leadId: null,
    leadName: "AB lead",
    provider: "vapi",
    connectionId: "vc_test",
    providerCallId: `call_${Math.random().toString(36).slice(2)}`,
    toNumber: "+91 90000 00011",
    language: "en-IN",
    startedAt: now,
    endedAt: now,
    durationS: 45,
    status: "completed",
    outcome: "verified",
    endReason: "completed",
    voicemailDetected: false,
    recordingUrl: null,
    turns: [
      { idx: 0, speaker: "agent", text: "Hello", atMs: 0, confidence: 1, sttMs: 0, llmTtftMs: 0, toolMs: 0, ttsTtfbMs: 0, totalMs: args.turnMs, interrupted: false },
      { idx: 1, speaker: "user", text: "Hi", atMs: 0, confidence: args.confidence, sttMs: 0, llmTtftMs: 0, toolMs: 0, ttsTtfbMs: 0, totalMs: 0, interrupted: false },
    ],
    toolCalls: [],
    costs: [],
    costTotal: args.cost ?? 5,
    latency: { waitMs: 600, sttMs: 120, llmTtftMs: args.turnMs, toolMs: 0, ttsTtfbMs: 140, networkMs: 80, p50Ms: args.turnMs, p95Ms: args.turnMs },
    fallbackModelUsed: false,
    policyBlocks: [],
    disclosurePresent: true,
    isTest: true,
    triggeredBy: "A/B",
    abExperimentId: args.experimentId,
    abVariantId: args.variantId,
  };
}

/** Experiment fixture with fully separated samples for variant b. */
function experimentFixture(overrides: Partial<AbExperiment> = {}): AbExperiment {
  return {
    id: "ab_test",
    pipelineId: "pl_test",
    name: "fixture",
    variable: "endOfTurnWaitMs",
    primaryMetric: "turnLatency",
    lowerIsBetter: true,
    variants: [
      { id: "a", label: "Wait 600 ms", patch: { endOfTurnWaitMs: 600 } },
      { id: "b", label: "Wait 900 ms", patch: { endOfTurnWaitMs: 900 } },
    ],
    sampleTarget: 5,
    alpha: 0.05,
    minEffectPct: 5,
    status: "running",
    createdAt: Date.now(),
    completedAt: null,
    winner: null,
    ...overrides,
  };
}

describe("statistics", () => {
  it("computes the normal CDF accurately", () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
  });

  it("ranks separated samples as significant and identical samples as a tie", () => {
    const separated = mannWhitneyU([1, 2, 3, 4, 5], [6, 7, 8, 9, 10]);
    expect(separated.p).toBeLessThan(0.02);
    expect(separated.z).toBeLessThan(0);

    const identical = mannWhitneyU([1, 2, 3, 4, 5], [5, 3, 1, 4, 2]);
    expect(identical.p).toBe(1);

    expect(mannWhitneyU([], [1, 2]).p).toBe(1);
    // All values tied in one group → zero variance → no significance.
    expect(mannWhitneyU([7, 7, 7], [7, 7, 7]).p).toBe(1);
  });

  it("reports smaller p-values as separation grows", () => {
    const near = mannWhitneyU([10, 11, 12, 13], [12, 13, 14, 15]);
    const far = mannWhitneyU([10, 11, 12, 13], [30, 31, 32, 33]);
    expect(far.p).toBeLessThan(near.p);
  });

  it("computes median and interpolated percentiles", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(percentile([1, 2, 3, 4, 5], 0.95)).toBeCloseTo(4.8, 5);
  });
});

describe("measurement from recorded calls", () => {
  it("extracts per-call latency and confidence samples, skipping unmeasurable calls", () => {
    const sessions = [
      trial({ pipelineId: "p", experimentId: "e", variantId: "a", turnMs: 1000, confidence: 0.9 }),
      trial({ pipelineId: "p", experimentId: "e", variantId: "a", turnMs: 800, confidence: 0.8 }),
    ];
    expect(metricSamples(sessions, "turnLatency")).toEqual([1000, 800]);
    expect(metricSamples(sessions, "sttConfidence")).toEqual([0.9, 0.8]);

    const noTurns: VoiceCallSession = { ...sessions[0], turns: [] };
    expect(metricSamples([noTurns], "sttConfidence")).toEqual([]);
    expect(metricSamples([noTurns], "turnLatency")).toEqual([sessions[0].latency.p50Ms]);

    const stats = summarizeVariant(sessions);
    expect(stats.n).toBe(2);
    expect(stats.latencyMedianMs).toBe(900);
    expect(stats.sttConfidenceMean).toBeCloseTo(0.85, 3);
    expect(stats.costMean).toBeCloseTo(5, 2);
  });
});

describe("single-variable guard (§20)", () => {
  it("accepts exactly one changed setting and rejects the rest", () => {
    const ok = singleVariableGuard(
      { id: "a", label: "on", patch: { backgroundDenoising: true } },
      { id: "b", label: "off", patch: { backgroundDenoising: false } },
    );
    expect(ok.ok).toBe(true);

    const same = singleVariableGuard(
      { id: "a", label: "x", patch: { backgroundDenoising: true } },
      { id: "b", label: "y", patch: { backgroundDenoising: true } },
    );
    expect(same.ok).toBe(false);

    const two = singleVariableGuard(
      { id: "a", label: "x", patch: { backgroundDenoising: true, maxTokens: 250 } },
      { id: "b", label: "y", patch: { backgroundDenoising: false, maxTokens: 400 } },
    );
    expect(two.ok).toBe(false);
    expect(two.message).toMatch(/2 settings/);
  });

  it("derives every catalog variable as a single change from the current settings", () => {
    const { config } = scene();
    for (const spec of abVariableList()) {
      const [a, b] = spec.variants(config.voiceSetup);
      expect(singleVariableGuard(a, b).ok).toBe(true);
      expect(a.patch).toHaveProperty(spec.key);
      expect(b.patch).toHaveProperty(spec.key);
    }
    const [a, b] = AB_VARIABLES.backgroundDenoising.variants(config.voiceSetup);
    expect(a.patch.backgroundDenoising).toBe(!b.patch.backgroundDenoising);
    expect(variantConfig(config, b).voiceSetup.backgroundDenoising).toBe(b.patch.backgroundDenoising);
  });
});

describe("verdict rules", () => {
  const sessionsFor = (exp: AbExperiment, a: number[], b: number[], metric: "turnLatency" | "sttConfidence" = "turnLatency") =>
    [
      ...a.map((x) => trial({ pipelineId: exp.pipelineId, experimentId: exp.id, variantId: "a", turnMs: metric === "turnLatency" ? x : 900, confidence: metric === "sttConfidence" ? x : 0.9 })),
      ...b.map((x) => trial({ pipelineId: exp.pipelineId, experimentId: exp.id, variantId: "b", turnMs: metric === "turnLatency" ? x : 900, confidence: metric === "sttConfidence" ? x : 0.9 })),
    ];

  it("withholds the verdict until every variant reaches the sample target", () => {
    const exp = experimentFixture();
    const verdict = judgeExperiment(exp, sessionsFor(exp, [1000, 1010, 1020], [800, 810, 820]));
    expect(verdict.sufficient).toBe(false);
    expect(verdict.winner).toBeNull();
    expect(verdict.reason).toMatch(/collect 2 more/i);
  });

  it("declares B the winner when it is clearly and significantly better", () => {
    const exp = experimentFixture();
    const verdict = judgeExperiment(exp, sessionsFor(exp, [1200, 1250, 1300, 1180, 1220], [800, 830, 860, 810, 840]));
    expect(verdict.sufficient).toBe(true);
    expect(verdict.pValue).toBeLessThan(exp.alpha);
    expect(verdict.effectPct).toBeLessThan(0);
    expect(verdict.winner).toBe("b");
  });

  it("keeps the current setting when A is the better variant", () => {
    const exp = experimentFixture();
    const verdict = judgeExperiment(exp, sessionsFor(exp, [800, 810, 820, 830, 840], [1300, 1320, 1340, 1360, 1380]));
    expect(verdict.winner).toBe("a");
  });

  it("reports no difference when the samples overlap", () => {
    const exp = experimentFixture();
    const verdict = judgeExperiment(exp, sessionsFor(exp, [900, 1100, 1000, 1200, 1000], [1000, 900, 1150, 1050, 980]));
    expect(verdict.winner).toBeNull();
    expect(verdict.reason).toMatch(/not significant|alike/i);
  });

  it("rejects significant effects that are too small to act on", () => {
    const exp = experimentFixture();
    const verdict = judgeExperiment(exp, sessionsFor(exp, [1000, 1001, 1002, 1003, 1004], [1005, 1006, 1007, 1008, 1009]));
    expect(verdict.sufficient).toBe(true);
    expect(verdict.pValue).toBeLessThan(exp.alpha);
    expect(verdict.winner).toBeNull();
    expect(verdict.reason).toMatch(/below the 5%/i);
  });

  it("judges higher-is-better metrics like transcript confidence", () => {
    const exp = experimentFixture({
      variable: "backgroundDenoising",
      primaryMetric: "sttConfidence",
      lowerIsBetter: false,
      variants: [
        { id: "a", label: "Denoising on", patch: { backgroundDenoising: true } },
        { id: "b", label: "Denoising off", patch: { backgroundDenoising: false } },
      ],
    });
    const on = [0.92, 0.94, 0.91, 0.93, 0.95];
    const off = [0.71, 0.73, 0.69, 0.72, 0.7];
    const verdict = judgeExperiment(exp, sessionsFor(exp, on, off, "sttConfidence"));
    expect(verdict.winner).toBe("a");
    expect(verdict.effectPct).toBeLessThan(0); // B is worse than A
  });
});

describe("experiment lifecycle in the store", () => {
  it("creates a single-variable experiment, judges recorded trials and applies the winner", () => {
    const { pipeline } = scene();
    const created = createAbExperiment(pipeline.id, "endOfTurnWaitMs", { sampleTarget: 5 });
    expect(created.ok, created.error).toBe(true);
    const exp = created.experiment!;
    expect(abExperimentsOf(pipeline.id).map((e) => e.id)).toContain(exp.id);

    // B (900 ms wait) measures faster turns in this fixture — winner B.
    for (let i = 0; i < 5; i++) {
      recordVoiceCall(trial({ pipelineId: pipeline.id, experimentId: exp.id, variantId: "a", turnMs: 1200 + i, confidence: 0.9 }));
      recordVoiceCall(trial({ pipelineId: pipeline.id, experimentId: exp.id, variantId: "b", turnMs: 800 + i, confidence: 0.9 }));
    }

    const before = agentConfigOf(pipeline.id)!.voiceSetup.endOfTurnWaitMs;
    const applied = applyAbWinner(exp.id);
    expect(applied.ok, applied.error).toBe(true);
    expect(applied.winner).toBe("b");
    const after = agentConfigOf(pipeline.id)!.voiceSetup;
    expect(after.endOfTurnWaitMs).toBe(900);
    expect(after.endOfTurnWaitMs).not.toBe(before);
    expect(abExperimentsOf(pipeline.id)[0]).toMatchObject({ status: "complete", winner: "b" });
  });

  it("refuses to apply a winner before the trials decide one", () => {
    const { pipeline } = scene();
    const created = createAbExperiment(pipeline.id, "backgroundDenoising");
    const res = applyAbWinner(created.experiment!.id);
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/no decided winner/i);
    expect(created.experiment!.variants.map((v) => Object.keys(v.patch)[0])).toEqual(["backgroundDenoising", "backgroundDenoising"]);
    expect(winnerPatch({ ...created.experiment!, winner: "b" })).toEqual(created.experiment!.variants[1].patch);
    expect(AB_DEFAULTS.sampleTarget).toBeGreaterThanOrEqual(3);
  });
});
