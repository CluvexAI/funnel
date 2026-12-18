// POST {variantIds?, format?}: the chosen flyers (or all of them) in one zip.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { zipVariants } from "@/lib/content-studio/flyer/publish";
import type { ExportFormat } from "@/lib/content-studio/flyer/types";

export const maxDuration = 120;

export async function POST(request: NextRequest, { params }: { params: Promise<{ portalId: string; flyerId: string }> }): Promise<Response> {
  await connection();
  const { portalId, flyerId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.view");
  if (!guard.ok) return guard.response;
  const b = await readJsonBody<Record<string, unknown>>(request);
  if (!b.ok) return b.response;
  const ids = (Array.isArray(b.body.variantIds) ? b.body.variantIds : []).filter((x): x is string => typeof x === "string");
  const format: ExportFormat = b.body.format === "jpg" || b.body.format === "webp" ? b.body.format : "png";
  const z = await zipVariants(portalId, flyerId, ids, format);
  if (!z.ok) return jsonError(z.error, z.code, z.status);
  return new Response(z.value as BodyInit, { headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="flyers.zip"', "Cache-Control": "no-store" } });
}
