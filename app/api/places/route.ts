// GET /api/places?q=… — Google Places autocomplete for the Client Portals
// create wizard (Find Address step). Server-side proxy so the Maps API key
// never reaches the browser. Graceful when GOOGLE_MAPS_API_KEY is unset.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { searchPlaces } from "@/lib/client-portals/places";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim();
  if (!q) return jsonError("Missing ?q= search text", "bad_request", 400);
  try {
    return NextResponse.json({ ok: true, ...(await searchPlaces(q)) });
  } catch {
    return jsonError("Places lookup failed", "places_error", 502);
  }
}
