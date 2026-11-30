// GET /app/:slug/assetlinks.json — Digital Asset Links for the store's app
// (plan §8). Served per origin in production ({slug}.shops.<domain> or the
// custom domain maps here); includes every known signing fingerprint (direct
// APK key + Play App Signing cert once available).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { assetLinksJson } from "@/lib/client-portals/android-build";
import { findMobileApp, findPortalBySlug, getPortalsDb, findSigningKey } from "@/lib/client-portals/store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal) return NextResponse.json([], { status: 404 });

  const app = findMobileApp(db, portal.id);
  if (!app) return NextResponse.json([], { status: 404 });

  const fingerprints = new Set<string>();
  const link = db.appAssetLinks.find((l) => l.packageName === app.packageName);
  for (const f of link?.sha256Fingerprints ?? []) fingerprints.add(f);
  const key = findSigningKey(db, app.id);
  if (key?.certSha256) fingerprints.add(key.certSha256);

  return new NextResponse(assetLinksJson(app.packageName, [...fingerprints]), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=300",
    },
  });
}
