// Content Studio — analytics & reports (plan §13 GET /clients/:id/analytics).
// Scorecards, per-post metrics, monthly exportable report.

import { connection } from "next/server";
import { type NextRequest } from "next/server";
import { jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import { scorecard, monthlyReport, performanceRows } from "@/lib/content-studio/analytics";
import { guardCs } from "@/lib/content-studio/guard";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  return jsonOk({
    scorecard: scorecard(portalId),
    report: monthlyReport(portalId),
    rows: performanceRows(portalId),
  });
}
