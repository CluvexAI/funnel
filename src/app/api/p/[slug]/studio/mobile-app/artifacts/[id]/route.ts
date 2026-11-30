// GET /api/p/:slug/studio/mobile-app/artifacts/:id — owner download of a build
// artifact (APK / Android Studio ZIP / Play Store kit / build report).
// Downloads are audit-logged (plan §7/§13).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { pushAudit } from "@/lib/client-portals/audit";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { readArtifact } from "@/lib/client-portals/android-build";
import { findAppArtifact, getPortalsDb, mutatePortalsDb } from "@/lib/client-portals/store";
import type { AppArtifact } from "@/lib/client-portals/types";

function contentTypeFor(artifact: AppArtifact): string {
  switch (artifact.type) {
    case "apk":
      return "application/vnd.android.package-archive";
    case "studio_zip":
    case "play_kit":
      return "application/zip";
    case "build_report":
      return "application/json";
    default:
      return "application/octet-stream";
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; id: string }> },
): Promise<Response> {
  await connection();
  const { slug, id } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const artifact = findAppArtifact(getPortalsDb(), id);
  if (!artifact || artifact.portalId !== guard.portal.id) {
    return jsonError("Artifact not found.", "not_found", 404);
  }
  if (artifact.revokedAt != null) {
    return jsonError("This build was revoked and can no longer be downloaded.", "revoked", 410);
  }

  const bytes = readArtifact(artifact);
  if (!bytes) return jsonError("Artifact file is missing from storage.", "artifact_missing", 404);

  mutatePortalsDb((db) => {
    pushAudit(db, {
      portalId: guard.portal.id,
      agencyId: guard.portal.agencyId,
      actorType: "owner",
      actorId: guard.session.id,
      action: "app.download",
      details: { artifactId: artifact.id, type: artifact.type, fileName: artifact.fileName },
    });
  });

  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "Content-Type": contentTypeFor(artifact),
      "Content-Disposition": `attachment; filename="${artifact.fileName}"`,
      "Content-Length": String(bytes.length),
      "X-Checksum-SHA256": artifact.sha256,
      "Cache-Control": "no-store",
    },
  });
}
