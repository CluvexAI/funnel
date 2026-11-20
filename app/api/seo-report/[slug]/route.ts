// GET /api/seo-report/[slug]: the public SEO, AEO & GEO report a reseller shared. Anyone with the link can read it. Only what the report shows is
// returned: no proposed fixes, no site or revision ids, no earlier-scan internals. Runs inside the workspace that made it.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { publicView } from "@/lib/seo-geo/public-view";
import { getScanBySlug } from "@/lib/seo-geo/store";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

async function GET_(_request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  const s = getScanBySlug(slug);
  if (!s) return NextResponse.json({ ok: false, error: "This report isn't available." }, { status: 404 });
  return NextResponse.json({ ok: true, report: publicView(s) }, { headers: { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" } });
}

const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => getScanBySlug(slug); };
export const GET = publicRoute(owning, GET_);
