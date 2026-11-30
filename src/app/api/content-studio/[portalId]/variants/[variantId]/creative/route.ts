// POST /api/content-studio/:portalId/variants/:variantId/creative — (re)creates the flyer image and/or
// the viral reel for a draft's topic. Answers 202 at once; the reel renders in the background
// (Next.js `after()`), so the UI polls the studio snapshot and watches `variant.extra.creative.status`.
// Body: { kinds?: ("flyer"|"video")[] }. Add ?wait=1 to block until finished (scripts, tests).

import { after, connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { generateCreativesForItem, markCreativeWorking, type CreativeKind } from "@/lib/content-studio/creative-gen";
import { guardCs } from "@/lib/content-studio/guard";
import { findVariant, mutateCsDb } from "@/lib/content-studio/store";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; variantId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, variantId } = await routeParams(params);
  const guard = guardCs(request, portalId, "media.upload");
  if (!guard.ok) return guard.response;
  const body = await readJsonBody<{ kinds?: unknown }>(request);
  const kinds: CreativeKind[] =
    body.ok && Array.isArray(body.body.kinds)
      ? (body.body.kinds.filter((k): k is CreativeKind => k === "flyer" || k === "video") as CreativeKind[])
      : ["flyer", "video"];
  if (kinds.length === 0) return jsonError("Nothing to create.", "bad_request", 400);

  const itemId = mutateCsDb((db) => findVariant(db, variantId, portalId)?.calendarItemId ?? null);
  if (!itemId) return jsonError("Draft not found.", "not_found", 404);

  if (!markCreativeWorking(portalId, itemId)) return NextResponse.json({ ok: true, status: "working" }, { status: 202 });
  const run = () => generateCreativesForItem(portalId, itemId, { kinds }).then(() => undefined);
  if (request.nextUrl.searchParams.get("wait") === "1") {
    const r = await generateCreativesForItem(portalId, itemId, { kinds });
    return NextResponse.json({ ok: true, status: r.error && !r.flyers && !r.video ? "failed" : "ready", ...r });
  }
  after(run);
  return NextResponse.json({ ok: true, status: "working" }, { status: 202 });
}
