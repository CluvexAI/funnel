// GET/PATCH/DELETE /api/client-portals/:id — portal details, edits (including the
// custom link name with its 90-day redirect) and soft delete.

import { sameBusinessName } from "@/lib/client-portals/slugs";
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { patchPortal, type PortalPatch } from "@/lib/client-portals/creation";
import { runLifecycleAction } from "@/lib/client-portals/lifecycle";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { listAudit } from "@/lib/client-portals/audit";
import { findBilling, getPortalsDb, listNotificationLog, toPortalCard } from "@/lib/client-portals/store";
import { currentUserId } from "@/lib/client-portals/user";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const db = getPortalsDb();
  const portal = db.portals.find((p) => p.id === id);
  if (!portal) return jsonError("Portal not found.", "not_found", 404);
  const now = Date.now();
  return NextResponse.json({
    ok: true,
    portal: toPortalCard(db, portal, now),
    billing: findBilling(db, portal.id),
    notifications: listNotificationLog(db, portal.id),
    audit: listAudit(db, portal.id, 50),
  });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const body = await readJsonBody<Partial<PortalPatch>>(request);
  if (!body.ok) return body.response;

  const db = getPortalsDb();
  const result = patchPortal(db, id, body.body, Date.now());
  if (!result.ok) return jsonError(result.errors.join(" "), "patch_failed", 400);
  if (result.slugChanged) flushNotificationQueue(Date.now());
  return NextResponse.json({
    ok: true,
    portal: toPortalCard(db, result.portal, Date.now()),
    slugChanged: result.slugChanged,
    redirectTo: result.redirectTo,
  });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const body = await readJsonBody<{ confirmName?: string }>(request).catch(
    (): { ok: true; body: { confirmName?: string } } => ({ ok: true, body: {} }),
  );
  const db = getPortalsDb();
  const portal = db.portals.find((p) => p.id === id);
  if (!portal) return jsonError("Portal not found.", "not_found", 404);

  // Delete confirms by typing the business name (§5.3).
  const confirmName = body.ok ? body.body.confirmName : undefined;
  if (!sameBusinessName(confirmName ?? "", portal.businessName)) {
    return jsonError("Type the business name exactly to confirm deletion.", "confirm_required", 400);
  }

  const result = runLifecycleAction("delete", id, (await currentUserId()), Date.now());
  if (!result.ok) return jsonError(result.error, "delete_failed", 400);
  return NextResponse.json({ ok: true, message: result.message });
}
