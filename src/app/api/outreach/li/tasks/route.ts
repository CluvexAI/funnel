// GET /api/outreach/li/tasks?account=<id> — the connection requests the extension may send now for a connected account (within today's number).
import type { NextRequest } from "next/server";
import { extensionTasks } from "@/lib/outreach/service";
import { connection, done, failure, probe, publicRoute, throttled, tokenOf } from "@/lib/outreach/ext-route";

export const GET = publicRoute(probe, async (request: NextRequest) => {
  await connection();
  if (throttled(tokenOf(request))) return failure({ error: "Too many calls. Wait a minute.", code: "throttled", status: 429 });
  const r = extensionTasks(request.nextUrl.searchParams.get("account") ?? "");
  return r.ok ? done({ ...r }) : failure({ error: r.error, code: "invalid", status: r.status });
});
