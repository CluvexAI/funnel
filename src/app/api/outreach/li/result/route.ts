// POST /api/outreach/li/result {taskId, outcome} — the extension reports what happened to one connection request.
import type { NextRequest } from "next/server";
import { extensionResult } from "@/lib/outreach/service";
import { connection, done, failure, probe, publicRoute, throttled, tokenOf } from "@/lib/outreach/ext-route";

export const POST = publicRoute(probe, async (request: NextRequest) => {
  await connection();
  if (throttled(tokenOf(request))) return failure({ error: "Too many calls. Wait a minute.", code: "throttled", status: 429 });
  const body = (await request.json().catch(() => null)) as { taskId?: unknown; outcome?: unknown } | null;
  const r = extensionResult(typeof body?.taskId === "string" ? body.taskId : "", body?.outcome);
  return r.ok ? done({ ...r }) : failure({ error: r.error, code: "invalid", status: r.status });
});
