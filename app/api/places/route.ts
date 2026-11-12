// GET /api/places?q=… — Google Places autocomplete for the Client Portals
// create wizard (Find Address step). Server-side proxy so the Maps API key
// never reaches the browser. Graceful when GOOGLE_MAPS_API_KEY is unset.
//
// Signed-in admin or reseller (once the first admin exists) and rate limited: every call spends Google quota, so it must not
// be open to anyone who finds the URL.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { searchPlaces, searchPlacesFree } from "@/lib/client-portals/places";

const recent: number[] = [];
const MAX_PER_MINUTE = 60;

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return jsonError("Too many lookups. Wait a minute.", "rate_limited", 429);
  recent.push(now);

  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 200);
  if (!q) return jsonError("Missing ?q= search text", "bad_request", 400);
  try {
    const google = await searchPlaces(q);
    if (google.configured) return NextResponse.json({ ok: true, ...google });
    // No Google key: fall back to OpenStreetMap so the wizard still gets real places + a structured address.
    try {
      return NextResponse.json({ ok: true, ...(await searchPlacesFree(q)) });
    } catch {
      return NextResponse.json({ ok: true, ...google });
    }
  } catch {
    return jsonError("Places lookup failed", "places_error", 502);
  }
}
