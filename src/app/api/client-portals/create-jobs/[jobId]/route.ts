// GET /api/client-portals/create-jobs/:jobId — the real build progress: the
// stage list recorded by the pipeline, the parity report and (when finished)
// the portal card. Poll this instead of animating a timer.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { getPortalsDb, toPortalCard } from "@/lib/client-portals/store";
import { currentAgencyId } from "@/lib/client-portals/user";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  const actorAgencyId = await currentAgencyId();
  await connection();
  const { jobId } = await params;
  const db = getPortalsDb();
  const job = db.createJobs.find((j) => j.id === jobId && j.agencyId === actorAgencyId);
  if (!job) return jsonError("Job not found.", "not_found", 404);
  const portal = job.portalId ? db.portals.find((p) => p.id === job.portalId) : null;
  const done = job.stages.filter((s) => s.status === "done").length;
  return NextResponse.json({
    ok: true,
    job,
    progress: Math.round((done / job.stages.length) * 100),
    portal: portal ? toPortalCard(db, portal, Date.now()) : null,
  });
}
