// Admin > Ruflo > Coding Agent > Claude Code sign-in: connect the agency's coding work to the admin's Claude account with their email.
//   GET -> { account }            POST {action: "connect", email} -> starts the sign-in on claude.ai (audited)
//                                 POST {action: "disconnect"}     -> signs out (audited)
// The sign-in itself happens on claude.ai, in a browser window on the computer the coding agent runs on. Nothing secret passes here.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { recordAudit } from "@/lib/admin/audit";
import { aiCodingEnabled, unavailableReason } from "@/lib/ai-coding/config";
import { claudeConnect, claudeDisconnect, claudeStatus } from "@/lib/ai-coding/claude-account";

export const GET = adminRoute(async () => {
  await connection();
  if (!aiCodingEnabled() || unavailableReason()) return failure({ error: unavailableReason() ?? "The AI Coding Agent is switched off.", code: "unavailable", status: 503 });
  const r = await claudeStatus();
  return r.ok ? done({ account: r.value }) : failure({ error: r.error, code: "runner", status: r.status });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (!aiCodingEnabled() || unavailableReason()) return failure({ error: unavailableReason() ?? "The AI Coding Agent is switched off.", code: "unavailable", status: 503 });
  const action = r.body.action;
  if (action !== "connect" && action !== "disconnect") return failure({ error: "Choose connect or disconnect.", code: "invalid", status: 400 });
  const out = action === "connect" ? await claudeConnect(typeof r.body.email === "string" ? r.body.email.trim() : "") : await claudeDisconnect();
  if (!out.ok) return failure({ error: out.error, code: out.status === 400 ? "invalid" : "runner", status: out.status });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: action === "connect" ? "ruflo.claude-connect" : "ruflo.claude-disconnect", targetType: "ruflo", targetId: "coding-agent", reason: action === "connect" ? "Started the Claude Code sign-in for the agency's coding work" : "Signed the agency's coding work out of Claude Code" });
  return done(action === "connect" ? { started: true } : { disconnected: true });
});
