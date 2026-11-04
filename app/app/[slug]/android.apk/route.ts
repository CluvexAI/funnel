// GET /app/:slug/android.apk — public download of the store's Android app
// (plan §10). Serves the latest published build with the Android package MIME
// type and an attachment disposition so a click on "Install App" downloads the
// APK. When no APK exists yet — or native settings changed since the last
// build — a fresh build runs on demand before serving.
//
// Revoked builds return 410 immediately; simple per-IP rate limiting keeps the
// build-on-demand path from being abused.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { ensureFreshApk, readArtifact } from "@/lib/client-portals/android-build";
import { classifyPlatform, ensureMobileApp, recordInstallEvent } from "@/lib/client-portals/mobile-app";
import {
  findMobileApp,
  findPortalBySlug,
  findSettings,
  getPortalsDb,
} from "@/lib/client-portals/store";
import { resolveStorefront } from "@/lib/client-portals/storefront";
import { clientIp } from "@/lib/client-portals/api-helpers";

// ─── Tiny in-memory sliding-window limiter (per process) ────────────────────
const HITS = new Map<string, number[]>();
const WINDOW_MS = 60_000;
const MAX_HITS = 12;

function allow(ip: string): boolean {
  const now = Date.now();
  const hits = (HITS.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= MAX_HITS) {
    HITS.set(ip, hits);
    return false;
  }
  hits.push(now);
  HITS.set(ip, hits);
  return true;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;

  const db = getPortalsDb();
  const portal = findPortalBySlug(db, slug);
  if (!portal || portal.status === "deleted" || portal.status === "archived") {
    return NextResponse.json({ ok: false, error: "Shop not found.", code: "not_found" }, { status: 404 });
  }

  const app = ensureMobileApp(
    portal,
    findSettings(db, portal.id),
    resolveStorefront(db, portal).launchUrl,
    "system",
  );
  if (!app || app.status === "revoked") {
    return NextResponse.json({ ok: false, error: "This app is not available.", code: "revoked" }, { status: 410 });
  }

  const ip = clientIp(request);
  if (!allow(ip)) {
    return NextResponse.json({ ok: false, error: "Too many requests — try again shortly.", code: "rate_limited" }, { status: 429 });
  }

  const artifact = await ensureFreshApk(app, portal.id);
  if (!artifact) {
    const build = getPortalsDb().appBuilds.find((b) => b.appId === app.id);
    return NextResponse.json(
      {
        ok: false,
        error: "The Android build failed — the store owner can retry from Store Studio ▸ Mobile App.",
        code: "build_failed",
        detail: build?.error?.message ?? null,
      },
      { status: 503 },
    );
  }
  if (artifact.revokedAt != null) {
    return NextResponse.json({ ok: false, error: "This build was revoked.", code: "revoked" }, { status: 410 });
  }

  const bytes = readArtifact(artifact);
  if (!bytes) {
    return NextResponse.json({ ok: false, error: "Artifact missing.", code: "artifact_missing" }, { status: 500 });
  }

  // Install funnel analytics (plan §4) — best effort, never blocks the download.
  const ua = request.headers.get("user-agent");
  const { platform, androidVersion } = classifyPlatform(ua);
  recordInstallEvent({
    portalId: portal.id,
    appId: app.id,
    event: "apk_download",
    platform,
    androidVersion,
    source: "direct",
  });

  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Disposition": `attachment; filename="${artifact.fileName}"`,
      "Content-Length": String(bytes.length),
      ETag: `"${artifact.sha256}"`,
      "X-Checksum-SHA256": artifact.sha256,
      "Cache-Control": "public, max-age=300",
    },
  });
}
