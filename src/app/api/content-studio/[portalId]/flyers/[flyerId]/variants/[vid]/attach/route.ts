// POST {mediaId?, postVariantId?}: put the flyer on a Google Business post draft (a new draft when no post is named). JPG and PNG only.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { attachToGbp } from "@/lib/content-studio/flyer/publish";
import { readFlyer } from "@/lib/content-studio/flyer/store";

export const maxDuration = 90;

export async function POST(request: NextRequest, { params }: { params: Promise<{ portalId: string; flyerId: string; vid: string }> }): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const r = await attachToGbp(portalId, flyerId, vid, { mediaId: typeof b.body.mediaId === "string" ? b.body.mediaId : undefined, postVariantId: typeof b.body.postVariantId === "string" ? b.body.postVariantId : undefined });
  if (!r.ok) return jsonError(r.error, r.code, r.status);
  return jsonOk({ ...r.value, flyer: readFlyer(portalId, flyerId) });
}
