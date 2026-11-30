// GET /api/shop/:slug/icon.svg — the generated PWA icon (initials on the portal's
// brand colour). Serves any ?size= the manifest asks for.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { findApp, findPortalBySlug, findSettings, getPortalsDb, initialsOf } from "@/lib/client-portals/store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);

  const size = Math.max(32, Math.min(1024, Number(new URL(request.url).searchParams.get("size")) || 512));
  const primary = findSettings(db, portal.id)?.branding.primary ?? findApp(db, portal.id)?.themeJson.primary ?? "#EC4899";
  const initials = initialsOf(portal);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="96" fill="${primary}"/>
  <text x="50%" y="50%" dy="0.35em" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="220" font-weight="700" fill="#fff">${initials}</text>
</svg>`;
  return new Response(svg, {
    headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" },
  });
}
