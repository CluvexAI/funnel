// The template gallery: name, what it suits, and its preferred colour sets.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { TEMPLATES } from "@/lib/content-studio/flyer/templates";

export async function GET(request: NextRequest, { params }: { params: Promise<{ portalId: string }> }): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "flyer.view");
  if (!guard.ok) return guard.response;
  return jsonOk({ templates: TEMPLATES.map((t) => ({ id: t.id, name: t.name, blurb: t.blurb, kinds: t.kinds, schemes: t.schemes })) });
}
