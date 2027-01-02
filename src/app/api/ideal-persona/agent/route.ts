// Ideal Customer Persona analyst: POST {messages:[{role,content}], setIds:[...]} answers about the chosen saved personas.
// One credit per question, returned if OpenAI fails (lib/credits/meter.ts). Nothing is saved: the conversation lives in the page.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { openIcpCall, pausedMessage } from "@/lib/ideal-persona/agent-config";
import { AgentError, askAgent, checkTurns, MAX_SETS_IN_CONTEXT } from "@/lib/ideal-persona/agent";
import { ICP_AGENTS } from "@/lib/ideal-persona/slugs";
import { getSet } from "@/lib/ideal-persona/store";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const TOOL = "ideal-persona-agent"; // not exported: a route file may only export its handlers
const MAX_PER_MINUTE = 20;
const recent = new Map<string, number[]>();
function tooFast(key: string, now = Date.now()): boolean {
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= MAX_PER_MINUTE) return true;
  list.push(now);
  recent.set(key, list);
  if (recent.size > 500) for (const k of recent.keys()) { if (!(recent.get(k) ?? []).some((t) => now - t < 60_000)) recent.delete(k); }
  return false;
}

const STATUS: Record<string, number> = { not_configured: 503, model_missing: 503, rejected: 502, busy: 429, upstream: 502, empty: 502 };
const PAUSED = "paused";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const body = (r.body ?? {}) as { messages?: unknown; setIds?: unknown };
  const turns = checkTurns(body.messages);
  if (!turns) return failure({ error: `Send 1 to 12 messages of text, ending with your question.`, code: "invalid", status: 400 });
  const ids = Array.isArray(body.setIds) ? body.setIds.filter((x): x is string => typeof x === "string") : [];
  if (ids.length > MAX_SETS_IN_CONTEXT) return failure({ error: `Pick up to ${MAX_SETS_IN_CONTEXT} saved sets.`, code: "invalid", status: 400 });
  // Only this workspace's sets can be read (the store is per workspace); an id that is not found is simply left out.
  const sets = ids.map((id) => getSet(id)).filter((s): s is NonNullable<typeof s> => s !== null);

  const ws = currentWorkspace();
  if (tooFast(ws ?? "agency")) return failure({ error: "Too many questions. Wait a minute and try again.", code: "throttled", status: 429 });

  try {
    // The agent is registered in Admin > AI agents: its pause switch, spend cap, key, model and extra instructions apply
    const call = openIcpCall(ICP_AGENTS.analyst, { maxTokens: 1200, task: turns[turns.length - 1].content.slice(0, 200), action: "answer" });
    if (call.stopped) return failure({ error: pausedMessage(call.why), code: PAUSED, status: 503 });
    const paid = await metered(ws, TOOL, () => askAgent(turns, sets, { call: { ...call, rescue: async (r) => { const out = await call.backup({ system: r.system, user: r.user, maxTokens: r.maxTokens }, r.reason, r.mainModel); return out ? { ...out, engine: out.via === "omniroute" ? "omniroute-backup" as const : "provider-backup" as const } : null; } } }), { units: 1 });
    if (!paid.ok) return failure({ error: paid.error, code: paid.code, status: paid.status });
    return done({ reply: paid.value.reply, model: paid.value.model, sets: sets.length });
  } catch (error) {
    if (error instanceof AgentError) return failure({ error: error.message, code: error.code, status: STATUS[error.code] ?? 502 });
    return failure({ error: "The analyst could not answer. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
