// GET /api/shop/:slug/sw.js — the per-portal service worker (CP-14): cached shell,
// stale-while-revalidate catalog data and an offline fallback.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { serviceWorkerSource } from "@/lib/client-portals/pwa";
import { findPortalBySlug, getPortalsDb } from "@/lib/client-portals/store";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const portal = findPortalBySlug(getPortalsDb(), slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);
  return new Response(serviceWorkerSource(portal.slug), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Service-Worker-Allowed": `/shop/${portal.slug}`,
      "Cache-Control": "no-cache",
    },
  });
}
