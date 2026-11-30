// GET/PUT /api/p/:slug/studio/mobile-app — Store Studio ▸ Mobile App
// (plan §13). GET returns the app config, build history, artifacts and the Play
// checklist; PUT applies validated identity/features/distribution updates and
// reports whether a rebuild is needed (plan §5.2).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { pushAudit } from "@/lib/client-portals/audit";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { guardOwner } from "@/lib/client-portals/guard";
import { isBuildRunning } from "@/lib/client-portals/android-build";
import {
  applyAppPatch,
  ensureMobileApp,
  mobileAppView,
  needsRebuild,
  normalizeIconConfig,
  validateAppPatch,
  type AppPatchInput,
} from "@/lib/client-portals/mobile-app";
import {
  findMobileApp,
  getPortalsDb,
  listAppArtifacts,
  listAppBuilds,
  mutatePortalsDb,
  originOf,
  portalLinks,
  findSettings,
} from "@/lib/client-portals/store";
import { resolveStorefront, validateLaunchUrl } from "@/lib/client-portals/storefront";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const { portal } = guard;

  // Lazily create the record the first time the panel opens (plan §5).
  const storefront = resolveStorefront(guard.db, portal);
  const app = ensureMobileApp(
    portal,
    findSettings(guard.db, portal.id),
    storefront.launchUrl,
    guard.session.portalId === portal.id ? "owner" : "agency",
  );
  normalizeIconConfig(app);

  const db = getPortalsDb();
  const view = mobileAppView(db, app, portal);
  const builds = listAppBuilds(db, app.id).slice(0, 10).map((b) => ({
    id: b.id,
    versionName: b.versionName,
    versionCode: b.versionCode,
    trigger: b.trigger,
    status: b.status,
    startedAt: b.startedAt,
    finishedAt: b.finishedAt,
    error: b.error,
    checks: b.checks,
    builtBy: b.builtBy,
    log: b.log.slice(-8),
    createdAt: b.createdAt,
  }));
  const artifacts = listAppArtifacts(db, app.id).map((a) => ({
    id: a.id,
    buildId: a.buildId,
    type: a.type,
    fileName: a.fileName,
    sizeBytes: a.sizeBytes,
    sha256: a.sha256,
    minSdk: a.minSdk,
    targetSdk: a.targetSdk,
    certSha256: a.certSha256,
    revokedAt: a.revokedAt,
    createdAt: a.createdAt,
    downloadUrl: `/api/p/${portal.slug}/studio/mobile-app/artifacts/${a.id}`,
  }));

  return NextResponse.json({
    ok: true,
    app,
    needsRebuild: view.needsRebuild,
    currentInputHash: view.currentInputHash,
    building: isBuildRunning(app.id) || app.status === "building",
    storefront: view.storefront,
    builds,
    artifacts,
    checklist: view.checklist,
    urls: {
      shopUrl: portalLinks(portal.slug, originOf()).shopUrl,
      installPageUrl: `/app/${portal.slug}`,
      apkUrl: `/app/${portal.slug}/android.apk`,
      privacyUrl: `/app/${portal.slug}/privacy`,
    },
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  const body = await readJsonBody<AppPatchInput>(request);
  if (!body.ok) return body.response;

  const { portal } = guard;
  const existing = findMobileApp(getPortalsDb(), portal.id);
  if (!existing) return jsonError("Mobile app not initialised.", "not_found", 404);

  // The launch URL is resolved from the public storefront; an explicit override
  // must still pass every build-time check (public path, HTTPS, right host).
  const storefront = resolveStorefront(guard.db, portal);
  const desiredStartUrl = body.body.startUrl?.trim() || storefront.launchUrl;
  const errors = [
    ...validateAppPatch(getPortalsDb(), existing, body.body),
    ...validateLaunchUrl(desiredStartUrl, storefront),
  ];
  if (errors.length > 0) return jsonError(errors.join(" "), "validation_failed", 422);

  mutatePortalsDb((db) => {
    const app = db.mobileApps.find((a) => a.id === existing.id);
    if (!app) return;
    applyAppPatch(app, { ...body.body, startUrl: desiredStartUrl });
    normalizeIconConfig(app);
    pushAudit(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      actorType: "owner",
      actorId: guard.session.id,
      action: "app.config_updated",
      details: { fields: Object.keys(body.body) },
    });
  });

  const updated = findMobileApp(getPortalsDb(), portal.id)!;
  return NextResponse.json({
    ok: true,
    app: updated,
    needsRebuild: needsRebuild(updated),
    message: "App settings saved.",
  });
}
