// GET /api/p/:slug/studio/mobile-app/icon.png — live icon preview for the
// Mobile App panel (circle / squircle / square masks, all adaptive layers).
// ?size=&layer=composite|background|foreground|monochrome&mask=none|circle|squircle|square&v=

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { ensureLocalUpload } from "@/lib/uploads/storage";
import { loadLogoPng, renderAppIconPng, type IconLayer, type IconMask } from "@/lib/client-portals/app-icon";
import { guardOwner } from "@/lib/client-portals/guard";
import { normalizeIconConfig } from "@/lib/client-portals/mobile-app";
import { findMobileApp, getPortalsDb } from "@/lib/client-portals/store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const app = findMobileApp(getPortalsDb(), guard.portal.id);
  if (!app) return new Response("Not initialised", { status: 404 });
  normalizeIconConfig(app);

  const sp = new URL(request.url).searchParams;
  const size = Math.max(32, Math.min(1024, Number(sp.get("size")) || 128));
  const layer = (sp.get("layer") as IconLayer) || "composite";
  const mask = (sp.get("mask") as IconMask) || "none";

  await ensureLocalUpload(app.icon.logoUrl);
  const png = renderAppIconPng(app.icon, { size, layer, mask, logo: loadLogoPng(app.icon.logoUrl) });
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "Cache-Control": "private, no-store",
    },
  });
}
