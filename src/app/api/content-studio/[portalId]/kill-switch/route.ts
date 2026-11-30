// Content Studio — kill switch & pause-all (plan §10 Controls, plan §13
// POST /clients/:id/kill-switch). Pauses all publishing instantly, per client.

import { connection } from "next/server";
import { type NextRequest } from "next/server";
import { jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb, findSettings, defaultSettings } from "@/lib/content-studio/store";
import { setKillSwitch, setPauseAll } from "@/lib/content-studio/scheduler";
import { guardCs } from "@/lib/content-studio/guard";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  const settings = findSettings(getCsDb(), portalId) ?? defaultSettings(portalId);
  return jsonOk({ killSwitch: settings.killSwitch, pausedAll: settings.pausedAll });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "kill_switch");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<{ killSwitch?: unknown; pausedAll?: unknown }>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;

  if (typeof body.killSwitch === "boolean") setKillSwitch(portalId, body.killSwitch);
  if (typeof body.pausedAll === "boolean") setPauseAll(portalId, body.pausedAll);

  const settings = findSettings(getCsDb(), portalId) ?? defaultSettings(portalId);
  return jsonOk({ killSwitch: settings.killSwitch, pausedAll: settings.pausedAll });
}
