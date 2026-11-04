// POST /api/client-portals/:id/resend-links — re-queue the link + code messages
// (separate messages per CP-10; rate limited to 5 resends per hour).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { flushNotificationQueue, resendPortalNotifications } from "@/lib/client-portals/notifications";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const result = resendPortalNotifications(id, Date.now());
  if (!result.ok) return jsonError(result.reason ?? "Resend failed.", "resend_failed", 429);
  flushNotificationQueue(Date.now());
  return NextResponse.json({ ok: true, message: "Links and access code re-sent (code in a separate message)." });
}
