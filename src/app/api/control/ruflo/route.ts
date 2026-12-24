// Admin > Ruflo — control of the Ruflo agent service (admin accounts only; the proxy refuses everyone else).
//   GET                      -> whether Ruflo is set up and reachable, plus its status, health and tool-server status
//   POST {tool, args?}       -> run ONE allowlisted Ruflo tool (see lib/ruflo/admin-client.ts); anything else is refused
// Every change (write tool) is written to the audit log. Reads are not.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { recordAudit } from "@/lib/admin/audit";
import { ALLOWED_TOOLS, callRuflo, isWriteTool, rufloConfig } from "@/lib/ruflo/admin-client";

export const GET = adminRoute(async () => {
  await connection();
  if (!rufloConfig()) return done({ configured: false, up: false }, { headers: { "Cache-Control": "no-store" } });
  const [status, health, mcp] = await Promise.all([callRuflo("system_status"), callRuflo("system_health"), callRuflo("mcp_status")]);
  const up = status.ok || health.ok || mcp.ok;
  return done({
    configured: true, up,
    error: up ? undefined : (!status.ok ? status.error : "Ruflo did not answer."),
    status: status.ok ? status.data : null, health: health.ok ? health.data : null, mcp: mcp.ok ? mcp.data : null,
  }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const tool = typeof r.body.tool === "string" ? r.body.tool : "";
  if (!Object.hasOwn(ALLOWED_TOOLS, tool)) return failure({ error: "That Ruflo action is not allowed.", code: "invalid", status: 400 });
  const args = r.body.args && typeof r.body.args === "object" && !Array.isArray(r.body.args) ? (r.body.args as Record<string, unknown>) : {};
  const out = await callRuflo(tool, args);
  if (!out.ok) return failure({ error: out.error, code: out.status === 503 ? "unavailable" : "refused", status: out.status });
  if (isWriteTool(tool)) {
    const target = (typeof args.agentId === "string" && args.agentId) || (typeof args.swarmId === "string" && args.swarmId) || (typeof args.taskId === "string" && args.taskId) || (typeof args.workflowId === "string" && args.workflowId) || (typeof args.key === "string" && args.key) || tool;
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action: `ruflo.${tool}`, targetType: "ruflo", targetId: String(target).slice(0, 128), reason: typeof r.body.reason === "string" ? r.body.reason : `Ran ${tool}`, details: tool === "config_set" ? { key: args.key } : undefined });
  }
  return done({ result: out.data });
});
