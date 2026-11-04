// GET /app/:slug/version.json — public update check (plan §10): the installed
// app compares this against its own versionCode and prompts for an update.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { ensureMobileApp } from "@/lib/client-portals/mobile-app";
import {
  findAppBuild,
  findMobileApp,
  findPortalBySlug,
  findSettings,
  getPortalsDb,
  latestApkArtifact,
} from "@/lib/client-portals/store";
import { resolveStorefront } from "@/lib/client-portals/storefront";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal || portal.status === "deleted") {
    return NextResponse.json({ ok: false, error: "Shop not found.", code: "not_found" }, { status: 404 });
  }
  const app = ensureMobileApp(portal, findSettings(db, portal.id), resolveStorefront(db, portal).launchUrl, "system");
  if (!app || app.status === "revoked") {
    return NextResponse.json({ ok: false, error: "This app is not available.", code: "revoked" }, { status: 410 });
  }

  const apk = latestApkArtifact(db, app.id);
  const build = apk ? findAppBuild(db, apk.buildId) : null;

  return NextResponse.json(
    {
      ok: true,
      slug: portal.slug,
      packageName: app.packageName,
      versionName: build?.versionName ?? app.versionName,
      versionCode: build?.versionCode ?? app.versionCode,
      sizeBytes: apk?.sizeBytes ?? null,
      sha256: apk?.sha256 ?? null,
      minSdk: apk?.minSdk ?? 26,
      targetSdk: apk?.targetSdk ?? 36,
      downloadUrl: `/app/${portal.slug}/android.apk`,
      publishedAt: apk?.createdAt ?? null,
    },
    { headers: { "Cache-Control": "public, max-age=60" } },
  );
}
