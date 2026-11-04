// POST /api/p/:slug/app — publish the business PWA (CP-14): builds the manifest,
// install URL, QR code and poster URL for the portal's shop link.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { guardOwner } from "@/lib/client-portals/guard";
import { buildManifest, appUrls } from "@/lib/client-portals/pwa";
import { pushAudit } from "@/lib/client-portals/audit";
import { findApp, findSettings, mutatePortalsDb, originOf } from "@/lib/client-portals/store";
import { resolveStorefront } from "@/lib/client-portals/storefront";
import { ownerWorkspaceData } from "@/lib/client-portals/workspace";

interface AppBody {
  action?: string;
  appName?: string;
  primary?: string;
  background?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
): Promise<Response> {
  await connection();
  const { slug } = await params;
  const guard = guardOwner(request, slug);
  if (!guard.ok) return guard.response;

  let body: AppBody = {};
  try {
    body = (await request.json()) as AppBody;
  } catch {
    body = {};
  }

  const now = Date.now();
  const origin = originOf();

  mutatePortalsDb((db) => {
    const portal = db.portals.find((p) => p.id === guard.portal.id);
    if (!portal) return;
    const app = findApp(db, portal.id);
    if (!app) return;
    const settings = findSettings(db, portal.id);

    if (body.appName) app.appName = body.appName;
    if (body.primary) app.themeJson = { ...app.themeJson, primary: body.primary };
    if (body.background) app.themeJson = { ...app.themeJson, background: body.background };

    app.manifestJson = buildManifest({ portal, settings, app, origin, storefront: resolveStorefront(db, portal) });
    const urls = appUrls(portal, origin);
    app.installUrl = urls.installUrl;
    app.qrCodeUrl = urls.qrCodeUrl;
    app.posterUrl = urls.posterUrl;
    app.publishedAt = now;
    app.version += 1;

    pushAudit(db, {
      portalId: portal.id,
      agencyId: portal.agencyId,
      actorType: "owner",
      actorId: `owner:${portal.id}`,
      action: "app.published",
      details: { version: app.version, installUrl: app.installUrl },
      now,
    });
  });

  return NextResponse.json({
    ok: true,
    message: "App published. The QR code and poster now point at your shop link.",
    workspace: ownerWorkspaceData(guard.db, guard.portal),
  });
}
