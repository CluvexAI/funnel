// GET /api/snapshots/:id/export — download a snapshot as JSON (never includes
// customer data, orders or secrets — CP-11).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { exportSnapshot } from "@/lib/client-portals/snapshots";
import { getPortalsDb } from "@/lib/client-portals/store";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const { id } = await params;
  const result = exportSnapshot(getPortalsDb(), id);
  if (!result.ok) return jsonError(result.error, "export_failed", 404);
  return new Response(result.json, {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="snapshot-${id}.json"`,
    },
  });
}
