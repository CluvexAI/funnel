// Ideal Customer Persona: GET lists the saved sets (and what one run costs), POST {businessName, offer, market, ...} writes new personas.
// Credits are taken before the writer is called and returned if it fails (lib/credits/meter.ts), so a failed run costs nothing.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { creditsFor, metered } from "@/lib/credits/meter";
import { agentApiKey } from "@/lib/agents/keys";
import { agentModel, modelProblem } from "@/lib/ideal-persona/agent";
import { ICP_AGENTS } from "@/lib/ideal-persona/slugs";
import { GenerationError, generatePersonas } from "@/lib/ideal-persona/generate";
import { checkInput } from "@/lib/ideal-persona/persona";
import { addSet, getSet, listSets, MAX_SETS } from "@/lib/ideal-persona/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const TOOL = "ideal-persona"; // not exported: a route file may only export its handlers
const MAX_PER_MINUTE = 6;
const recent = new Map<string, number[]>();
function tooFast(key: string, now = Date.now()): boolean {
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= MAX_PER_MINUTE) return true;
  list.push(now);
  recent.set(key, list);
  if (recent.size > 500) for (const k of recent.keys()) { if (!(recent.get(k) ?? []).some((t) => now - t < 60_000)) recent.delete(k); }
  return false;
}

export const GET = ownerRoute(async () => {
  await connection();
  const money = creditsFor(currentWorkspace(), TOOL);
  const agent = creditsFor(currentWorkspace(), "ideal-persona-agent");
  const analysis = creditsFor(currentWorkspace(), "ideal-persona-analysis");
  const feedback = creditsFor(currentWorkspace(), "ideal-persona-feedback");
  const calendar = creditsFor(currentWorkspace(), "ideal-persona-calendar");
  const rewrite = creditsFor(currentWorkspace(), "ideal-persona-rewrite");
  return done({ calendarPrice: calendar.price, rewritePrice: rewrite.price, sets: listSets(), price: money.price, analysisPrice: analysis.price, feedbackPrice: feedback.price, balance: money.credits, maxSets: MAX_SETS, agent: { ready: Boolean(agentApiKey(ICP_AGENTS.analyst)), model: agentModel(), price: agent.price, problem: modelProblem() } });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const checked = checkInput(r.body);
  if (!checked.ok) return failure({ error: checked.error, code: "invalid", status: 400 });
  const ws = currentWorkspace();
  if (tooFast(ws ?? "agency")) return failure({ error: "Too many requests. Wait a minute and try again.", code: "throttled", status: 429 });

  try {
    // The personas already made for this business, so the new one is a different person.
    const same = checked.input.businessName.toLowerCase();
    const existing = listSets().filter((s) => s.businessName.toLowerCase() === same).slice(0, 6)
      .flatMap((s) => getSet(s.id)?.personas ?? []).slice(0, 8).map((p) => `${p.name}: ${p.tagline}`.slice(0, 200));
    const paid = await metered(ws, TOOL, () => generatePersonas(checked.input, checked.count, undefined, existing), { units: checked.count });
    if (!paid.ok) return failure({ error: paid.error, code: paid.code, status: paid.status });
    const set = addSet(checked.input, paid.value);
    return done({ set }, { status: 201 });
  } catch (error) {
    if (error instanceof GenerationError) return failure({ error: error.message, code: error.code, status: error.code === "not_configured" ? 503 : error.code === "busy" ? 429 : 502 });
    return failure({ error: "The personas could not be written. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
