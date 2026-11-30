// GET /api/shop/:slug/icon.png — the store's generated app icon (monogram or
// uploaded logo on the brand gradient) for the web-app manifest and previews.
// ?size=192|512|…&maskable=1 — never a lock or placeholder glyph.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { ensureLocalUpload } from "@/lib/uploads/storage";
import { renderAppIconPng, loadLogoPng, type IconLayer, type IconMask } from "@/lib/client-portals/app-icon";
import { normalizeIconConfig } from "@/lib/client-portals/mobile-app";
import { findMobileApp, findPortalBySlug, findSettings, getPortalsDb } from "@/lib/client-portals/store";
import { defaultIconConfig } from "@/lib/client-portals/app-icon";
import type { AppIconConfig } from "@/lib/client-portals/types";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return new Response("Not found", { status: 404 });

  const sp = new URL(request.url).searchParams;
  const size = Math.max(32, Math.min(1024, Number(sp.get("size")) || 512));
  const maskable = sp.get("maskable") === "1";
  const layer = (sp.get("layer") as IconLayer) || "composite";
  const mask: IconMask = maskable ? "none" : ((sp.get("mask") as IconMask) || "none");

  const app = findMobileApp(db, portal.id);
  let icon: AppIconConfig;
  if (app) {
    normalizeIconConfig(app);
    icon = app.icon;
  } else {
    icon = defaultIconConfig(findSettings(db, portal.id)?.branding.primary ?? "#EC4899", portal.businessName);
  }

  await ensureLocalUpload(icon.logoUrl);
  const png = renderAppIconPng(icon, { size, layer, mask, logo: loadLogoPng(icon.logoUrl) });
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "Cache-Control": "public, max-age=3600",
    },
  });
}
