// POST /api/outreach/li/network {accountId, people: [{name, headline, url, location}]}: the extension reports the connections it read from the linked
// LinkedIn account's own connections page (My network). Same bearer token as capture.
import type { NextRequest } from "next/server";
import { saveNetwork } from "@/lib/outreach/li-hub";
import { connection, done, failure, probe, publicRoute, throttled, tokenOf } from "@/lib/outreach/ext-route";

export const POST = publicRoute(probe, async (request: NextRequest) => {
  await connection();
  if (throttled(tokenOf(request), 30)) return failure({ error: "Too many calls. Wait a minute.", code: "throttled", status: 429 });
  const body = (await request.json().catch(() => null)) as { accountId?: unknown; people?: unknown } | null;
  const r = saveNetwork(typeof body?.accountId === "string" ? body.accountId : "", body?.people);
  return r.ok ? done({ ...r }) : failure({ error: r.error, code: "invalid", status: r.status });
});
