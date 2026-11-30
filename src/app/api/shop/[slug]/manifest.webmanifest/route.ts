// GET /api/shop/:slug/manifest.webmanifest — the per-portal PWA manifest (CP-14).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { buildManifest } from "@/lib/client-portals/pwa";
import { findApp, findPortalBySlug, findSettings, getPortalsDb, originOf } from "@/lib/client-portals/store";
import { resolveStorefront } from "@/lib/client-portals/storefront";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Shop not found.", "not_found", 404);

  const manifest = buildManifest({
    portal,
    settings: findSettings(db, portal.id),
    app: findApp(db, portal.id),
    origin: originOf(),
    storefront: resolveStorefront(db, portal),
  });
  return new Response(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json",
      "Cache-Control": "public, max-age=300",
    },
  });
}
