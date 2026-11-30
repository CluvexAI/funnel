// POST /api/p/:slug/studio/mobile-app/build — kick off an Android build
// (plan §13, idempotent per app: concurrent requests share one running build).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { pushAudit } from "@/lib/client-portals/audit";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { startAppBuild } from "@/lib/client-portals/android-build";
import { findMobileApp, getPortalsDb, mutatePortalsDb } from "@/lib/client-portals/store";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<{ reason?: string; versionName?: string }>(request);
  if (!body.ok) return body.response;

  const { portal } = guard;
  const app = findMobileApp(getPortalsDb(), portal.id);
  if (!app) return jsonError("Mobile app not initialised — open the Mobile App panel first.", "not_found", 404);
  if (app.status === "revoked") return jsonError("App distribution is revoked.", "revoked", 409);

  // Optional version bump alongside the build (plan §5.2 changelog).
  if (body.body.versionName && body.body.versionName !== app.versionName) {
    if (!/^\d+\.\d+\.\d+$/.test(body.body.versionName.trim())) {
      return jsonError("Version must look like 1.0.0.", "validation_failed", 422);
    }
    mutatePortalsDb((db) => {
      const a = db.mobileApps.find((x) => x.id === app.id);
      if (a) {
        a.versionName = body.body.versionName!.trim();
        a.updatedAt = Date.now();
      }
    });
  }

  mutatePortalsDb((db) => {
    pushAudit(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      actorType: "owner",
      actorId: guard.session.id,
      action: "app.build",
      details: { reason: body.body.reason ?? "manual" },
    });
  });

  // Runs in the background; the panel polls GET …/builds/{id}.
  const buildPromise = startAppBuild({
    appId: app.id,
    portalId: portal.id,
    trigger: "manual",
    actorId: guard.session.id,
  });
  const build = await Promise.race([
    buildPromise,
    new Promise<{ id: string; status: string }>((resolve) =>
      setTimeout(() => resolve({ id: "pending", status: "building" }), 250),
    ),
  ]);

  return NextResponse.json({ ok: true, buildId: build.id, status: build.status });
}
