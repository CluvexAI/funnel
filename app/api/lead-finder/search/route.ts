// POST /api/lead-finder/search {query, location, pageToken?} — every search spends Google Places quota, so resellers have a daily limit per workspace.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { searchBusinesses } from "@/lib/lead-finder/search";
import { currentWorkspace } from "@/lib/workspace-context";
import { metered } from "@/lib/credits/meter";
import { ownerRoute } from "@/lib/workspace-guard";

const recent: number[] = [];
const MAX_PER_MINUTE = 20;

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return failure({ error: "Too many searches. Wait a minute and try again.", code: "throttled", status: 429 });
  recent.push(now);

  // Resellers: quota and credits first, charged before the search and refunded if it fails (lib/credits/meter.ts).
  try {
    const out = await metered(currentWorkspace(), "lead-finder", () => searchBusinesses({ query: str(r.body.query), location: str(r.body.location), pageToken: str(r.body.pageToken) || undefined }), { now });
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
    return NextResponse.json({ ok: true, ...out.value });
  } catch {
    return failure({ error: "The search failed. Try again.", code: "search_error", status: 502 });
  }
}

export const POST = ownerRoute(POST_);
