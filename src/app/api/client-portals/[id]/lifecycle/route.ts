// POST /api/client-portals/:id/lifecycle — { action: pause | resume | archive |
// restore | delete } with the §5.3 action rules enforced server-side.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { runLifecycleAction } from "@/lib/client-portals/lifecycle";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { sameBusinessName } from "@/lib/client-portals/slugs";
import { getPortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentUserId } from "@/lib/client-portals/user";

interface LifecycleBody {
  action?: string;
  confirmName?: string;
}

const ACTIONS = new Set(["pause", "resume", "archive", "restore", "delete", "purge"]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const body = await readJsonBody<LifecycleBody>(request);
  if (!body.ok) return body.response;

  const action = body.body.action ?? "";
  if (!ACTIONS.has(action)) return jsonError("Unknown lifecycle action.", "bad_request", 400);

  const db = getPortalsDb();
  const portal = db.portals.find((p) => p.id === id);
  if (!portal) return jsonError("Portal not found.", "not_found", 404);
  if (action === "delete" && !sameBusinessName(body.body.confirmName ?? "", portal.businessName)) {
    return jsonError("Type the business name exactly to confirm deletion.", "confirm_required", 400);
  }

  const result = runLifecycleAction(action as "pause", id, (await currentUserId()), Date.now());
  if (!result.ok) return jsonError(result.error, "lifecycle_failed", 400);
  // A portal deleted forever no longer exists — there is no card to return.
  if (action === "purge") return NextResponse.json({ ok: true, message: result.message, portal: null });
  if (action !== "delete") flushNotificationQueue(Date.now());
  return NextResponse.json({
    ok: true,
    message: result.message,
    portal: toPortalCard(getPortalsDb(), result.portal, Date.now()),
  });
}
