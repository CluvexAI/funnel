// GET /api/snapshots — list & search snapshots (tab: system | mine | imported).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { allSnapshots } from "@/lib/client-portals/snapshots";
import { getPortalsDb, toSnapshotPublic } from "@/lib/client-portals/store";
import { currentAgencyId } from "@/lib/client-portals/user";

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const url = new URL(request.url);
  const tab = url.searchParams.get("tab") ?? "all";
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();

  const db = getPortalsDb();
  // Template snapshots are shared; imported / saved ones are only visible to the agency that owns them.
  const agencyId = await currentAgencyId();
  let snapshots = allSnapshots(db).filter((s) => s.type === "system" || s.ownerId === agencyId).map(toSnapshotPublic);
  if (tab === "system" || tab === "mine" || tab === "imported") {
    const type = tab === "mine" ? "mine" : tab;
    snapshots = snapshots.filter((s) => s.type === type);
  }
  if (q) {
    snapshots = snapshots.filter(
      (s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q),
    );
  }
  return NextResponse.json({ ok: true, snapshots });
}
