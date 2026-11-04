// GET /api/p/:slug/manifest.webmanifest — installable manifest for the OWNER
// dashboard (/p/:slug), so "Install App" there opens the browser's install
// dialog. Public by design: it carries only the business name, brand colour and
// icon URLs — no codes, orders or customer data.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { findApp, findPortalBySlug, findSettings, getPortalsDb } from "@/lib/client-portals/store";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return jsonError("Not found.", "not_found", 404);
  const settings = findSettings(db, portal.id);
  const app = findApp(db, portal.id);
  const name = `${app?.appName || portal.businessName} — Dashboard`;
  const primary = settings?.branding.primary || "#EC4899";
  const iconBase = `/api/shop/${portal.slug}/icon.png`;
  const manifest = {
    name,
    short_name: (app?.appName || portal.businessName).slice(0, 12),
    description: `${portal.businessName} owner dashboard`,
    id: `/p/${portal.slug}`,
    start_url: `/p/${portal.slug}?source=pwa`,
    scope: `/p/${portal.slug}`,
    display: "standalone",
    background_color: "#0A0A0F",
    theme_color: primary,
    icons: [
      { src: `${iconBase}?size=192`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `${iconBase}?size=512`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `${iconBase}?size=512&maskable=1`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
  return new Response(JSON.stringify(manifest), {
    headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-cache" },
  });
}
