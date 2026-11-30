// POST /api/snapshots/import — import an uploaded snapshot file (§12, CP-11):
// size/type checks, schema + version validation, unsafe-content scan, preview.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { importSnapshotStandalone, MAX_IMPORT_BYTES } from "@/lib/client-portals/snapshots";
import { toSnapshotPublic } from "@/lib/client-portals/store";
import { currentAgencyId, currentUserId } from "@/lib/client-portals/user";

interface ImportBody {
  json?: string;
  fileName?: string;
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const body = await readJsonBody<ImportBody>(request);
  if (!body.ok) return body.response;
  const raw = body.body.json ?? "";
  if (!raw) return jsonError("Attach a snapshot .json file to import.", "bad_request", 400);
  if (raw.length > MAX_IMPORT_BYTES) {
    return jsonError(`Snapshot file exceeds ${Math.round(MAX_IMPORT_BYTES / 1024)} KB.`, "too_large", 413);
  }

  const result = importSnapshotStandalone(raw, {
    agencyId: (await currentAgencyId()),
    actorId: (await currentUserId()),
    now: Date.now(),
  });
  if (!result.ok) return jsonError(result.errors.join(" "), "import_failed", 400);
  return NextResponse.json({
    ok: true,
    snapshot: toSnapshotPublic(result.snapshot),
    warnings: result.warnings,
    fileName: body.body.fileName ?? null,
  });
}
