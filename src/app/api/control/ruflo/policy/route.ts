// Admin > Ruflo > Coding Agent policy: the kill switch, models and limits every run follows.
//   GET -> the policy        POST {enabled?, models?, maxTurns?, runSeconds?, web?} -> change it (audited)

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { recordAudit } from "@/lib/admin/audit";
import { ALL_MODELS, POLICY_LIMITS, getPolicy, setPolicy } from "@/lib/ruflo/policy";
import { aiCodingEnabled, unavailableReason } from "@/lib/ai-coding/config";
import { runnerStatus } from "@/lib/ai-coding/runner";
import { githubConfig } from "@/lib/ai-coding/github";
import { previewOrigin } from "@/lib/ai-coding/live-preview";

export const GET = adminRoute(async () => {
  await connection();
  const runner = aiCodingEnabled() && !unavailableReason() ? await runnerStatus() : { up: false };
  return done({ policy: getPolicy(), allModels: ALL_MODELS, limits: POLICY_LIMITS, enabledOnServer: aiCodingEnabled(), unavailable: unavailableReason(), runner, previewConfigured: previewOrigin() !== null, githubConfigured: githubConfig() !== null }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const before = getPolicy();
  const out = setPolicy(r.body, actor.email);
  if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "ruflo.coding-policy", targetType: "ruflo", targetId: "coding-agent", reason: before.enabled !== out.policy.enabled ? (out.policy.enabled ? "Switched the AI Coding Agent on" : "Switched the AI Coding Agent off") : "Changed the coding agent policy", details: { enabled: out.policy.enabled, models: out.policy.models, maxTurns: out.policy.maxTurns, runSeconds: out.policy.runSeconds, web: out.policy.web, livePreview: out.policy.livePreview, github: out.policy.github } });
  return done({ policy: out.policy });
});
