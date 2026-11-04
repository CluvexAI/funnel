// Content Studio — publish job actions (plan §13 POST /publish-jobs/:id/retry).
// One-click retry or cancel from the Publishing Queue.

import { connection } from "next/server";
import { type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb } from "@/lib/content-studio/store";
import { queueView, retryJob, cancelJob } from "@/lib/content-studio/scheduler";
import { guardCs } from "@/lib/content-studio/guard";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; jobId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, jobId } = await routeParams(params);
  const guard = guardCs(request, portalId, "publish.manage");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<{ action?: unknown }>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const action = typeof bodyRes.body.action === "string" ? bodyRes.body.action : "retry";

  const result = action === "cancel" ? cancelJob(portalId, jobId) : retryJob(portalId, jobId);
  if (!result.ok) return jsonError(result.error ?? "Queue action failed.", "bad_request", 400);
  return jsonOk({ jobs: queueView(getCsDb(), portalId) });
}
