// GET /api/client-portals/:id/notifications — the delivery log for the card's
// status chips and the notifications panel (CP-10).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { getPortalsDb, listNotificationLog, notificationSummary } from "@/lib/client-portals/store";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const db = getPortalsDb();
  const portal = db.portals.find((p) => p.id === id);
  if (!portal) return jsonError("Portal not found.", "not_found", 404);
  return NextResponse.json({
    ok: true,
    notifications: listNotificationLog(db, id),
    summary: notificationSummary(db, id),
  });
}
