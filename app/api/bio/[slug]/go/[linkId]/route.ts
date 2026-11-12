// Public click tracker: GET /api/bio/<slug>/go/<linkId> counts the click and redirects to the stored link.
// The destination comes from the server-side record only, never from the request, so this can't be used as an
// open redirect.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { recordClick } from "@/lib/link-in-bio/store";
import { getPageBySlug as getPageBySlugProbe } from "@/lib/link-in-bio/store";
import { publicRoute } from "@/lib/workspace-guard";

async function GET_(_request: NextRequest, ctx: { params: Promise<{ slug: string; linkId: string }> }): Promise<Response> {
  await connection();
  const { slug, linkId } = await ctx.params;
  const target = recordClick(slug, linkId);
  if (!target) return new NextResponse("This link isn't available.", { status: 404 });
  const res = NextResponse.redirect(target, 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getPageBySlugProbe(slug); };
export const GET = publicRoute(owning, GET_);
