// GET /api/p/:slug/android-project — stream the Android Studio project (ZIP)
// whose WebView shell renders this portal's live storefront.
//
// Store Studio → Mobile App hands this download to the owner, who opens it in
// Android Studio and builds the APK there. The shell points at /shop/:slug, so
// the packaged app is the same page as the Live Preview and never needs a
// rebuild for content changes.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { resolveStoreBackground } from "@/lib/client-portals/backgrounds";
import { buildAndroidProjectZip } from "@/lib/client-portals/android-project";
import { guardOwner } from "@/lib/client-portals/guard";
import { defaultIconConfig } from "@/lib/client-portals/app-icon";
import { normalizeIconConfig } from "@/lib/client-portals/mobile-app";
import { findMobileApp, findSettings, getPortalsDb } from "@/lib/client-portals/store";
import { resolveStorefront } from "@/lib/client-portals/storefront";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();

  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const { db, portal } = guard;
  const settings = findSettings(db, portal.id);
  const canvas = resolveStoreBackground(settings?.branding.background);

  const app = findMobileApp(db, portal.id);
  const icon = app ? (normalizeIconConfig(app), app.icon) : defaultIconConfig(settings?.branding.primary ?? "#EC4899", portal.businessName);

  const zip = buildAndroidProjectZip({
    slug: portal.slug,
    businessName: portal.businessName,
    shopUrl: resolveStorefront(db, portal).launchUrl,
    primary: settings?.branding.primary,
    backgroundCss: canvas.css,
    backgroundMode: canvas.mode,
    icon,
  });

  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="cluvex-${portal.slug}-android.zip"`,
      "Content-Length": String(zip.length),
      "Cache-Control": "no-store",
    },
  });
}
