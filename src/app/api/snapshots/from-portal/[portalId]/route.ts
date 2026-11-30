// POST /api/snapshots/from-portal/:portalId — "Save portal as snapshot" (My Snapshots).
// Configuration only — customer data, orders and secrets are never exported (CP-11).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { savePortalAsSnapshot } from "@/lib/client-portals/snapshots";
import { mutatePortalsDb, toSnapshotPublic } from "@/lib/client-portals/store";
import { currentAgencyId, currentUserId } from "@/lib/client-portals/user";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  const actorAgencyId = await currentAgencyId();
  const actorUserId = await currentUserId();
  await connection();
  const { portalId } = await params;
  let result!: ReturnType<typeof savePortalAsSnapshot>;
  mutatePortalsDb((db) => {
    result = savePortalAsSnapshot(db, portalId, {
      agencyId: actorAgencyId,
      actorId: actorUserId,
      now: Date.now(),
    });
  });
  if (!result.ok) return jsonError(result.errors.join(" "), "save_failed", 400);
  return NextResponse.json({ ok: true, snapshot: toSnapshotPublic(result.snapshot) });
}
