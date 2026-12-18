// POST: make the flyers. Answers at once (202) and works in the background; the page polls the flyer. The `key` makes a retry safe: the same key never runs or charges twice.

import { connection } from "next/server";
import { after, type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { currentWorkspace } from "@/lib/workspace-context";
import { guardCs } from "@/lib/content-studio/guard";
import { claimJob, runJob } from "@/lib/content-studio/flyer/jobs";
import { campaignProblem, isAspect } from "@/lib/content-studio/flyer/validate";
import { readFlyer } from "@/lib/content-studio/flyer/store";
import { aiImagesAvailable } from "@/lib/content-studio/flyer/background";
import { runUnits } from "@/lib/content-studio/flyer/generate";

export const maxDuration = 300;
const KEY = /^[A-Za-z0-9_-]{8,64}$/;

export async function POST(request: NextRequest, { params }: { params: Promise<{ portalId: string; flyerId: string }> }): Promise<Response> {
  await connection();
  const { portalId, flyerId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const f = readFlyer(portalId, flyerId);
  if (!f) return jsonError("That flyer was not found.", "not_found", 404);
  const problem = campaignProblem(f.profile, f.campaign);
  if (problem) return jsonError(problem, "bad_request", 400);
  const key = typeof b.body.key === "string" && KEY.test(b.body.key) ? b.body.key : `run${Date.now().toString(36)}`;
  const aspect = isAspect(b.body.aspect) ? b.body.aspect : "landscape";
  const ws = currentWorkspace();
  if (!claimJob(portalId, flyerId, key)) return jsonOk({ started: false, message: "A run is already going, or this one already finished." });
  after(() => runJob(portalId, flyerId, key, ws, { aspect }).catch(() => undefined));
  return Response.json({ ok: true, started: true, credits: runUnits(f.design, aiImagesAvailable()) }, { status: 202 });
}
