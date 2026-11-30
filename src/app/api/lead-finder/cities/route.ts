// GET /api/lead-finder/cities?q=pun → [{city, state, country}]: suggestions for the City box, so State and Country fill themselves.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { engineConfig, searchCities } from "@/lib/lead-finder/engine";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const cfg = engineConfig();
  if (!cfg) return NextResponse.json({ ok: true, cities: [] });
  try {
    return NextResponse.json({ ok: true, cities: await searchCities(cfg, request.nextUrl.searchParams.get("q") ?? "") });
  } catch {
    return NextResponse.json({ ok: true, cities: [] }); // suggestions are a convenience; the engine being down shows up on search
  }
}

export const GET = ownerRoute(GET_);
