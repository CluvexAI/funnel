// GET /api/client-portals/:id/parity — the parity report (26 modules) for a portal.
// Plain GET = the fast data checks. ?live=1 adds live route probes (GET-only
// requests to every page and API, using a short-lived internal owner session).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { parityExternal } from "@/lib/client-portals/content-seed";
import { checkParity, diffAgainstReference } from "@/lib/client-portals/parity";
import { runLiveProbe } from "@/lib/client-portals/parity-probe";
import { getPortalsDb } from "@/lib/client-portals/store";
import { currentAgencyId } from "@/lib/client-portals/user";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const actorAgencyId = await currentAgencyId();
  await connection();
  const { id } = await params;
  const db = getPortalsDb();
  const portal = db.portals.find((p) => p.id === id && p.agencyId === actorAgencyId && p.status !== "deleted");
  if (!portal) return jsonError("Portal not found.", "not_found", 404);

  const parity = checkParity(db, portal, parityExternal(portal.id));
  const live = request.nextUrl.searchParams.get("live") === "1" ? await runLiveProbe(request.nextUrl.origin, portal.id) : null;
  return NextResponse.json({
    ok: true,
    status: portal.status,
    parity,
    live: live ? { ready: live.failures.length === 0, results: live.results, failures: live.failures } : undefined,
    referenceDiff: diffAgainstReference(db, portal.id),
  });
}
