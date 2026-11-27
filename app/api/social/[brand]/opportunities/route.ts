// GET /api/social/[brand]/opportunities - the ranked ideas (?status=new|drafted|dismissed): each with its score breakdown, "why this can work", sources and freshness.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { listOpportunities } from "@/lib/social-ai/store";

export const GET = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const brand = (await ctx.params).brand;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  const s = request.nextUrl.searchParams.get("status");
  return done({ ok: true, opportunities: listOpportunities(brand, s === "new" || s === "drafted" || s === "dismissed" ? s : undefined) });
});
