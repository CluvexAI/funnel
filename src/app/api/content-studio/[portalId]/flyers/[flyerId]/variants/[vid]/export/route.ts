// POST {preset?, format?}: render the design and save it as a Content Studio media file. Also answers whether Google Business accepts it.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { exportVariant } from "@/lib/content-studio/flyer/publish";
import { readFlyer } from "@/lib/content-studio/flyer/store";

export const maxDuration = 90;

export async function POST(request: NextRequest, { params }: { params: Promise<{ portalId: string; flyerId: string; vid: string }> }): Promise<Response> {
  await connection();
  const { portalId, flyerId, vid } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.edit");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const format = b.body.format === "jpg" || b.body.format === "png" || b.body.format === "webp" ? b.body.format : undefined;
  const r = await exportVariant(portalId, flyerId, vid, { preset: typeof b.body.preset === "string" ? b.body.preset : undefined, format });
  if (!r.ok) return jsonError(r.error, r.code, r.status);
  return jsonOk({ media: r.value.media, file: r.value.file, google: r.value.google, flyer: readFlyer(portalId, flyerId) });
}
