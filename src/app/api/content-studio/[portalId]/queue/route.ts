// Content Studio — publish queue (plan §13 GET /clients/:id/publish-jobs).
// Job actions (retry/cancel) live in ./[jobId]/route.ts.

import { connection } from "next/server";
import { type NextRequest } from "next/server";
import { jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb } from "@/lib/content-studio/store";
import { queueView } from "@/lib/content-studio/scheduler";
import { guardCs } from "@/lib/content-studio/guard";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  return jsonOk({ jobs: queueView(getCsDb(), portalId) });
}
