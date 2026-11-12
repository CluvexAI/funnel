// POST /api/e2e/reset — TEST-ONLY. Clears the isolated e2e data files so every
// Playwright test starts from an empty store. 404 unless E2E_TEST_MODE=1 AND the
// stores point at the e2e folder (it can never wipe the real .data store).

import { rmSync } from "node:fs";
import { NextResponse, connection } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { resetPortalsStore } from "@/lib/client-portals/store";

export async function POST(): Promise<Response> {
  await connection();
  const portals = process.env.PORTALS_STORE_PATH ?? "";
  const cs = process.env.CONTENT_STUDIO_STORE_PATH ?? "";
  const isolated = /[\\/]e2e[\\/]/.test(portals) && /[\\/]e2e[\\/]/.test(cs);
  if (process.env.E2E_TEST_MODE !== "1" || !isolated) return jsonError("Not found.", "not_found", 404);
  resetPortalsStore();
  rmSync(cs, { force: true });
  return NextResponse.json({ ok: true });
}
