// GET /api/social/[brand]/review-rules - review-to-post rules. POST { accountIds, minRating: 1-5, template? } - make one. Reviews that qualify become posts waiting for approval.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond, unknownBrand } from "@/lib/social/http";
import { createReviewRule, listReviewRules } from "@/lib/social/store-more";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, rules: listReviewRules(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(createReviewRule((await ctx.params).brand, r.body), "rule");
});
