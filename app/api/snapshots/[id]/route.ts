// GET /api/snapshots/:id — snapshot details incl. the setup guide content.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { findSnapshot, SNAPSHOT_SCHEMA_VERSION } from "@/lib/client-portals/snapshots";
import { getPortalsDb, toSnapshotPublic } from "@/lib/client-portals/store";
import { currentAgencyId } from "@/lib/client-portals/user";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const snapshot = findSnapshot(getPortalsDb(), id);
  if (!snapshot || (snapshot.type !== "system" && snapshot.ownerId !== (await currentAgencyId()))) return jsonError("Snapshot not found.", "not_found", 404);
  return NextResponse.json({
    ok: true,
    snapshot: toSnapshotPublic(snapshot),
    config: snapshot.configJson,
    guide: {
      steps: [
        "Select this snapshot and continue to the address step.",
        "Confirm the business address and fill in the company details.",
        "Submit — the portal, shop link, owner link and access code are generated.",
        "Send the client their links and code (separate messages).",
        "Open the owner workspace to fine-tune the menu, hours and WhatsApp store.",
      ],
      schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    },
  });
}
