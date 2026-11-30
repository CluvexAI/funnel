// POST /api/outreach/li/pair {code, url} — the extension, signed in to a LinkedIn profile, confirms an account with its one-time code.
import type { NextRequest } from "next/server";
import { completePairing } from "@/lib/outreach/service";
import { connection, done, failure, probe, publicRoute, refuse, throttled, tokenOf } from "@/lib/outreach/ext-route";

export const POST = publicRoute(probe, async (request: NextRequest) => {
  await connection();
  const token = tokenOf(request);
  if (throttled(token, 20)) return failure({ error: "Too many tries. Wait a minute.", code: "throttled", status: 429 });
  const body = (await request.json().catch(() => null)) as { code?: unknown; url?: unknown } | null;
  const r = completePairing(body?.code, body?.url);
  return r.ok ? done({ ...r }) : failure({ error: r.error, code: "invalid", status: r.status });
});
void refuse;
