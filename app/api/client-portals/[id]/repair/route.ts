// POST /api/client-portals/:id/repair — "Retry setup": re-runs the idempotent
// provisioners, the data parity check AND the live route probes. Fills only
// what is missing (never touches owner edits). A setup_incomplete portal that
// now passes both becomes active and its portal-ready links are queued.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { parityExternal, seedBrandProfile } from "@/lib/client-portals/content-seed";
import { repairPortal } from "@/lib/client-portals/creation";
import { flushNotificationQueue } from "@/lib/client-portals/notifications";
import { runLiveProbe } from "@/lib/client-portals/parity-probe";
import { getPortalsDb, mutatePortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentAgencyId } from "@/lib/client-portals/user";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const actorAgencyId = await currentAgencyId();
  await connection();
  const { id } = await params;
  const before = getPortalsDb().portals.find((p) => p.id === id && p.agencyId === actorAgencyId && p.status !== "deleted");
  if (!before) return jsonError("Portal not found.", "not_found", 404);

  try {
    seedBrandProfile(before);
  } catch {
    // reported by the parity check below (F-24) — don't hide the other results
  }
  const now = Date.now();
  // 1) fill whatever is missing (idempotent), 2) probe the live pages, 3) activate only if both pass.
  mutatePortalsDb((db) => repairPortal(db, id, now, parityExternal(id), [{ id: "F-25", reason: "probing" }]));
  const live = await runLiveProbe(request.nextUrl.origin, id);
  const result = mutatePortalsDb((db) => repairPortal(db, id, Date.now(), parityExternal(id), live.failures));
  if (!result.ok) return jsonError(result.error, "repair_failed", 400);
  if (result.activated) flushNotificationQueue(Date.now());
  const db = getPortalsDb();
  const portal = db.portals.find((p) => p.id === id)!;
  return NextResponse.json({
    ok: true,
    activated: result.activated,
    parity: result.parity,
    live: { ready: live.failures.length === 0, results: live.results, failures: live.failures },
    portal: toPortalCard(db, portal, Date.now()),
  });
}
