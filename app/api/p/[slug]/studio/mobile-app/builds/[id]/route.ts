// GET /api/p/:slug/studio/mobile-app/builds/:id — build progress, checks and
// log tail (plan §13).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { isBuildRunning } from "@/lib/client-portals/android-build";
import { findAppBuild, findMobileApp, getPortalsDb, listAppArtifacts } from "@/lib/client-portals/store";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> },
): Promise<Response> {
  await connection();
  const { slug, id } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const db = getPortalsDb();
  const app = findMobileApp(db, guard.portal.id);
  const build = findAppBuild(db, id);
  if (!app || !build || build.appId !== app.id) return jsonError("Build not found.", "not_found", 404);

  return NextResponse.json({
    ok: true,
    build: {
      id: build.id,
      versionName: build.versionName,
      versionCode: build.versionCode,
      trigger: build.trigger,
      status: build.status,
      startedAt: build.startedAt,
      finishedAt: build.finishedAt,
      error: build.error,
      checks: build.checks,
      log: build.log.slice(-12),
      createdAt: build.createdAt,
    },
    running: isBuildRunning(app.id),
    artifacts: listAppArtifacts(db, app.id)
      .filter((a) => a.buildId === build.id)
      .map((a) => ({
        id: a.id,
        type: a.type,
        fileName: a.fileName,
        sizeBytes: a.sizeBytes,
        sha256: a.sha256,
        downloadUrl: `/api/p/${guard.portal.slug}/studio/mobile-app/artifacts/${a.id}`,
      })),
  });
}
