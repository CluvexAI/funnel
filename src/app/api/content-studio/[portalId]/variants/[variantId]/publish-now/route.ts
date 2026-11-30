// POST /api/content-studio/:portalId/variants/:variantId/publish-now — one-click direct posting of ONE
// platform variant. Runs the same publisher pipeline as a scheduled post, immediately. Posting is real
// only when CS_PUBLISH_MODE=live (the default "sandbox" simulates the platform) — `mode` tells the UI which.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { publishVariantNow } from "@/lib/content-studio/scheduler";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string; variantId: string }> },
): Promise<Response> {
  await connection();
  const { portalId, variantId } = await routeParams(params);
  const guard = guardCs(request, portalId, "publish.manage");
  if (!guard.ok) return guard.response;
  const result = await publishVariantNow(portalId, variantId);
  const mode = (process.env.CS_PUBLISH_MODE || "sandbox").toLowerCase() === "live" ? "live" : "sandbox";
  return NextResponse.json({ ...result, mode }, { status: result.state === "blocked" ? 409 : 200 });
}
