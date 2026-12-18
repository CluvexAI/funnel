// POST {aspect?, newBackground?, key}: the same words and template as a new design, in another shape or on a new picture. A new AI picture costs one credit.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { currentWorkspace } from "@/lib/workspace-context";
import { guardCs } from "@/lib/content-studio/guard";
import { restyleVariant } from "@/lib/content-studio/flyer/jobs";
import { readFlyer } from "@/lib/content-studio/flyer/store";
import { isAspect } from "@/lib/content-studio/flyer/validate";

export const maxDuration = 120;
const KEY = /^[A-Za-z0-9_-]{8,64}$/;

export async function POST(request: NextRequest, { params }: { params: Promise<{ portalId: string; flyerId: string; vid: string }> }): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const key = typeof b.body.key === "string" && KEY.test(b.body.key) ? b.body.key : `rs${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const r = await restyleVariant(portalId, flyerId, vid, currentWorkspace(), { aspect: isAspect(b.body.aspect) ? b.body.aspect : undefined, newBackground: b.body.newBackground === true, key });
  if (!r.ok) return jsonError(r.error, "restyle", r.error === "That flyer is gone." ? 404 : 500);
  return jsonOk({ variantId: r.variantId, flyer: readFlyer(portalId, flyerId) });
}
