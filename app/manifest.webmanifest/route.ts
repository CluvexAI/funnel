// GET /manifest.webmanifest — the dedicated per-store web manifest, served from
// the store's own origin (per-store sub-domain or verified custom domain).
// Host-keyed: the request's Host selects the store.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { buildManifest } from "@/lib/client-portals/pwa";
import { findApp, findSettings, getPortalsDb, originOf } from "@/lib/client-portals/store";
import { findPortalByStorefrontHost, resolveStorefront } from "@/lib/client-portals/storefront";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const host = request.headers.get("host") ?? "";
  const db = getPortalsDb();
  const portal = findPortalByStorefrontHost(db, host);
  if (!portal) return new Response("Not found", { status: 404 });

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
