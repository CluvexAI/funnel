// POST /api/client-portals/:id/pay — pay a Due portal or renew for another year
// (Deducts the configured price from Build Credits, extends the term, unfreezes).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { payPortal } from "@/lib/client-portals/billing";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { getPortalsDb, mutatePortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentUserId } from "@/lib/client-portals/user";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const actorUserId = await currentUserId();
  await connection();
  const { id } = await params;
  const now = Date.now();
  let result!: ReturnType<typeof payPortal>;
  mutatePortalsDb((db) => {
    result = payPortal(db, id, actorUserId, now);
  });
  if (!result.ok) return jsonError(result.error, "pay_failed", 400);
  flushNotificationQueue(Date.now());
  const db = getPortalsDb();
  const portal = db.portals.find((p) => p.id === id);
  if (!portal) return jsonError("Portal not found.", "not_found", 404);
  return NextResponse.json({
    ok: true,
    billing: result.billing,
    portal: toPortalCard(db, portal, now),
  });
}
