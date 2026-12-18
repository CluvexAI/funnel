// POST: check the design again and save the report ("Check again"). Costs nothing.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { recheckFlyer } from "@/lib/content-studio/flyer/evaluate";
import { readFlyer, setQuality } from "@/lib/content-studio/flyer/store";

export const maxDuration = 60;

export async function POST(request: NextRequest, { params }: { params: Promise<{ portalId: string; flyerId: string; vid: string }> }): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const f = readFlyer(portalId, flyerId);
  const v = f?.variants.find((x) => x.id === vid);
  if (!f || !v) return jsonError("That design was not found.", "not_found", 404);
  try {
    const checked = await recheckFlyer(v, f);
    if (checked.quality) setQuality(portalId, flyerId, vid, checked.quality);
    return jsonOk({ flyer: readFlyer(portalId, flyerId) });
  } catch {
    return jsonError("The check could not run. Try again.", "check", 500);
  }
}
