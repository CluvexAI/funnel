// Run the coding agent on a project. POST {prompt, mode?: "plan" | "edit", model?} streams one JSON event per line:
// queued / session / text / tool / changes / storage / error, then one final "done" with the credits used.
//
// Credits are held BEFORE the run, the run is capped to a dollar budget the hold covers, and the unused part is returned
// when it ends (lib/ai-coding/usage.ts). The caller leaving stops the work. The workspace comes from the account.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { callRunner } from "@/lib/ai-coding/runner";
import { relayRun } from "@/lib/ai-coding/relay";
import { projectAccess, runnerFailure, upstreamFailure } from "@/lib/ai-coding/route-support";
import { mcpForRun } from "@/lib/ai-coding/mcp";
import { setSession } from "@/lib/ai-coding/store";
import { kindNote } from "@/lib/ai-coding/templates";
import { holdForRun, settleRun } from "@/lib/ai-coding/usage";
import { liveAgentsForRun } from "@/lib/ruflo/agent-defs";
import { getPolicy } from "@/lib/ruflo/policy";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

const MAX_PROMPT = 20_000;
const MAX_STARTS_PER_MINUTE = 10;
const recent = new Map<string, number[]>();

function tooFast(key: string, now = Date.now()): boolean {
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= MAX_STARTS_PER_MINUTE) return true;
  list.push(now);
  recent.set(key, list);
  if (recent.size > 500) for (const k of recent.keys()) { if (!(recent.get(k) ?? []).some((t) => now - t < 60_000)) recent.delete(k); }
  return false;
}

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  const policy = getPolicy();
  if (!policy.enabled) return failure({ error: "The AI Coding Agent is switched off right now. Ask your admin.", code: "disabled", status: 503 });
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;

  const prompt = typeof r.body.prompt === "string" ? r.body.prompt.trim() : "";
  if (!prompt) return failure({ error: "Describe what you want built.", code: "invalid", status: 400 });
  if (prompt.length > MAX_PROMPT) return failure({ error: `Keep the request under ${MAX_PROMPT.toLocaleString("en-US")} characters.`, code: "invalid", status: 400 });
  const mode = r.body.mode === "plan" ? "plan" : "edit";
  if (typeof r.body.model === "string" && r.body.model && !policy.models.includes(r.body.model)) return failure({ error: "That model is not available. Choose another.", code: "invalid", status: 400 });
  const model = typeof r.body.model === "string" && policy.models.includes(r.body.model) ? r.body.model : policy.models[0];
  // How hard the agent thinks: only the five levels the runner knows; anything else is refused, nothing is passed through
  const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
  if (r.body.effort !== undefined && (typeof r.body.effort !== "string" || !EFFORTS.includes(r.body.effort))) return failure({ error: "Choose an effort from the list.", code: "invalid", status: 400 });
  const effort = typeof r.body.effort === "string" ? r.body.effort : undefined;

  const { project, ctx } = a;
  if (tooFast(`${ctx.ws ?? "agency"}`)) return failure({ error: "Too many runs at once. Wait a minute and try again.", code: "throttled", status: 429 });

  const hold = holdForRun(ctx.ws);
  if (!hold.ok) return failure({ error: hold.error, code: hold.code, status: hold.status });

  const startedAt = Date.now();
  const agents = liveAgentsForRun(policy.models);
  // The reseller's own MCP servers: only when the admin allows it, and never in a plan-only run (their tools can change things)
  const mcpServers = policy.userMcp && mode === "edit" ? mcpForRun() : [];
  const runCtx = { ...ctx, mode, limits: { budgetUsd: hold.budgetUsd, web: policy.web, maxTurns: policy.maxTurns, runSeconds: policy.runSeconds, ...(policy.commands && mode === "edit" ? { exec: true, execSeconds: 180, diskMb: 1500 } : {}) } } as const;
  // A project that began as a web app, mobile app or API tells the agent so, in front of what the person typed
  const note = kindNote(project.kind, { commands: policy.commands && mode === "edit" });
  const sent = note ? `${note}\n\n${prompt}` : prompt;
  const send = (sessionId?: string) => callRunner(runCtx, "/run", { method: "POST", body: { prompt: sent, sessionId, model, mode, ...(effort ? { effort } : {}), ...(agents.length ? { agents } : {}), ...(mcpServers.length ? { mcpServers } : {}) }, signal: request.signal });

  let upstream: Response;
  try {
    upstream = await send(project.sessionId);
    if (upstream.status === 404 && project.sessionId) {
      // The runner restarted and forgot the conversation: start a new one in the same project files
      setSession(project.id, undefined);
      upstream = await send(undefined);
    }
  } catch (error) {
    settleRun(hold, { ok: false, costUsd: 0 });
    return runnerFailure(error);
  }
  if (!upstream.ok || !upstream.body) {
    settleRun(hold, { ok: false, costUsd: 0 });
    return upstreamFailure(upstream);
  }

  return new Response(relayRun({ upstream, hold, projectId: project.id, userId: ctx.userId, startedAt }), {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}, ["admin", "reseller"]);
