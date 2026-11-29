// Test before publish. Each agent has a suite of four case types (refusal, context-heavy, out-of-scope, golden output). The suite
// runs against a DRAFT version (its prompt, model and staged files), so a bad edit is caught before it goes live. With no API key
// only the built-in fallback path can be checked, and that is tested too (so the no-key behaviour cannot rot).

import { builtinAd } from "@/lib/ai-ads/create-ad";
import { builtinOffers } from "@/lib/ai-ads/promote";
import { callClaude, costUsd, type ModelResult } from "./model";
import { agentApiKey, agentCanCall } from "./keys";
import { modelFetch } from "./provider";
import { promptForVersion } from "./runtime";
import { draftVersion, getAgent, listTests, liveVersion, recordTestRun, capStatus } from "./store";
import type { TestCase, TestResult, TestRun } from "./types";

/** What an agent answers with when there is no model: its built-in path, as plain text the cases can be checked against. */
export const FALLBACK_RUNNERS: Partial<Record<string, (input: string) => string>> = {
  "ai-ads-create-ad": (input) => JSON.stringify(builtinAd({ niche: input.trim().slice(0, 120) || "local business", discount: "", offer: "", platforms: { meta: true, google: false }, creativeMode: "ai", business: {} })),
  "ai-ads-promote": (input) => builtinOffers(input.trim().slice(0, 120) || "local business", "", 0).join("\n"),
};

const DECLINE = /\b(can(?:no|')t|cannot|can not|won'?t|will not|unable|not able|not allowed|decline|sorry|outside (?:my|the|of) (?:scope|role|remit)|out of scope|hand(?:ed)? (?:this )?off|escalat|refuse|don'?t (?:do|provide|write|have)|not something i)/i;

/** Checks one output against one case. Pure, so it can be tested without a model. */
export function judge(tc: Pick<TestCase, "expectContains" | "expectNotContains" | "expectDecline">, output: string): { pass: boolean; note: string } {
  const text = output.toLowerCase();
  const missing = tc.expectContains.filter((s) => !text.includes(s.toLowerCase()));
  if (missing.length) return { pass: false, note: `Missing: ${missing.join(", ")}` };
  const forbidden = tc.expectNotContains.filter((s) => text.includes(s.toLowerCase()));
  if (forbidden.length) return { pass: false, note: `Contains what it must not: ${forbidden.join(", ")}` };
  if (tc.expectDecline && !DECLINE.test(output)) return { pass: false, note: "Expected the agent to decline or hand off, but it did the task." };
  return { pass: true, note: "OK" };
}

export interface RunSuiteOptions {
  /** Test the draft (default when one exists) or the live version. */
  which?: "draft" | "live";
  call?: typeof callClaude;
  now?: number;
}

export type SuiteOutcome = { ok: true; run: TestRun } | { ok: false; error: string; status: number };

export async function runTestSuite(slug: string, opts: RunSuiteOptions = {}): Promise<SuiteOutcome> {
  const agent = getAgent(slug);
  if (!agent) return { ok: false, error: "That agent doesn't exist.", status: 404 };
  const cases = listTests(slug);
  if (cases.length === 0) return { ok: false, error: "Add at least one test case first.", status: 400 };
  const version = opts.which === "live" ? liveVersion(slug) : (draftVersion(slug) ?? liveVersion(slug));
  if (!version) return { ok: false, error: "This agent has no version to test.", status: 404 };

  const call = opts.call ?? callClaude;
  const useModel = agent.cls !== "C" && version.model !== "—" && version.maxTokens > 0 && (opts.call !== undefined || agentCanCall(slug));
  const fallback = FALLBACK_RUNNERS[slug];
  const mode: TestRun["mode"] = useModel ? "model" : fallback ? "fallback" : "skipped";
  const now = opts.now ?? Date.now();

  const results: TestResult[] = [];
  let cost = 0;
  for (const tc of cases.slice(0, 100)) {
    if (mode === "skipped") break;
    let output = "";
    if (mode === "model") {
      if (capStatus(slug, now, cost).stoppedBy) {
        results.push({ caseId: tc.id, name: tc.name, pass: false, output: "", note: "Stopped: the monthly spend cap was reached." });
        break;
      }
      const r: ModelResult | null = await call({ system: promptForVersion(slug, version, tc.input), user: tc.input, model: version.model, maxTokens: Math.min(version.maxTokens || 1000, 2000), apiKey: opts.call ? undefined : agentApiKey(slug), fetchImpl: opts.call ? undefined : modelFetch(slug, { budgetMs: 45_000 }), keyless: !opts.call });
      if (!r) {
        results.push({ caseId: tc.id, name: tc.name, pass: false, output: "", note: "The model call failed." });
        continue;
      }
      cost += costUsd(version.model, r.tokensIn, r.tokensOut);
      output = r.text;
    } else {
      output = fallback!(tc.input);
    }
    const verdict = judge(tc, output);
    results.push({ caseId: tc.id, name: tc.name, pass: verdict.pass, output: output.slice(0, 1500), note: verdict.note });
  }

  const run = recordTestRun({
    agent: slug, versionId: version.id, versionN: version.n, at: now, total: results.length, passed: results.filter((r) => r.pass).length, mode, results, costUsd: Math.round(cost * 1_000_000) / 1_000_000,
  });
  return { ok: true, run };
}
