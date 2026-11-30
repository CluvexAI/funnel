// GET /api/client-portals/analyze/:jobId — the analysis job's current stages (poll every ~500 ms).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { jsonError } from "@/lib/client-portals/api-helpers";
import { getAnalysis } from "@/lib/client-portals/analysis-job";
import { currentAgencyId } from "@/lib/client-portals/user";

export async function GET(request: NextRequest, { params }: { params: Promise<{ jobId: string }> }): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const { jobId } = await params;
  const job = getAnalysis(jobId, await currentAgencyId());
  if (!job) return jsonError("Analysis not found (it may have expired).", "not_found", 404);
  const { idempotencyKey: _k, agencyId: _a, ...view } = job;
  void _k;
  void _a;
  return NextResponse.json({ ok: true, job: view });
}
