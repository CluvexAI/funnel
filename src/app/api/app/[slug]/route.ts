// GET /api/app/:slug — public install-page data (plan §10). Buyer-safe subset
// of the app record: version, size, checksum, install help. Never owner PII.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { ensureMobileApp, publicAppInfo } from "@/lib/client-portals/mobile-app";
import {
  findMobileApp,
  findPortalByPreviousSlug,
  findPortalBySlug,
  findSettings,
  getPortalsDb,
  originOf,
  portalLinks,
} from "@/lib/client-portals/store";
import { resolveStorefront } from "@/lib/client-portals/storefront";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug) ?? findPortalByPreviousSlug(db, slug, Date.now());
  if (!portal || portal.status === "deleted") {
    return NextResponse.json({ ok: false, error: "App not found.", code: "not_found" }, { status: 404 });
  }

  ensureMobileApp(portal, findSettings(db, portal.id), resolveStorefront(db, portal).launchUrl, "system");
  const info = publicAppInfo(getPortalsDb(), portal);
  if (!info) {
    return NextResponse.json({ ok: false, error: "This app is not available.", code: "revoked" }, { status: 410 });
  }
  return NextResponse.json(info);
}
