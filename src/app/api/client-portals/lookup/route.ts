// GET /api/client-portals/lookup?q=… — Google Business Profile lookup for the Create Client Portal wizard.
// After "Find address", the wizard calls this to prefill Company Details (phone, website, address, category).
// Server-side only (the Maps key never reaches the browser), admin only, rate limited like /api/places.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { lookupBusiness } from "@/lib/client-portals/business-profile";

const recent: number[] = [];
const MAX_PER_MINUTE = 30;

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return jsonError("Too many lookups. Wait a minute.", "rate_limited", 429);
  recent.push(now);

  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 200);
  if (q.length < 2) return jsonError("Missing ?q= search text", "bad_request", 400);
  return NextResponse.json({ ok: true, ...(await lookupBusiness(q)) });
}
