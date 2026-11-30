// POST /api/client-portals/parity/backfill — bring every existing portal up to
// the Parity Contract. Fill-missing only: the reference portal (Kaltivater
// Groups) must report `changed: false` — that proves the manifest describes it.
// Run it after each deploy so existing portals gain newly added modules.

import { NextResponse, connection } from "next/server";
import { parityExternal, seedBrandProfile } from "@/lib/client-portals/content-seed";
import { backfillParity } from "@/lib/client-portals/parity";
import { getPortalsDb, mutatePortalsDb } from "@/lib/client-portals/store";
import { currentAgencyId } from "@/lib/client-portals/user";

export async function POST(): Promise<Response> {
  await connection();
  const now = Date.now();
  for (const p of getPortalsDb().portals) {
    if (p.agencyId !== (await currentAgencyId()) || p.status === "deleted") continue;
    try {
      seedBrandProfile(p, now);
    } catch {
      // surfaces as an F-24 failure in the report
    }
  }
  const results = mutatePortalsDb((db) => backfillParity(db, now, (p) => parityExternal(p.id)));
  return NextResponse.json({
    ok: true,
    portals: results.map((r) => ({ slug: r.slug, changed: r.changed, passed: r.report.passed, total: r.report.total, failures: r.report.failures })),
  });
}
