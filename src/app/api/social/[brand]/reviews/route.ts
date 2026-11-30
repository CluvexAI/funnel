// GET /api/social/[brand]/reviews - the reviews kept for review-to-post. POST { author?, rating, text } - add a review by hand (to try the rules; real connections will bring the brand's own).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond, unknownBrand } from "@/lib/social/http";
import { addReview, listReviews } from "@/lib/social/store-more";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, reviews: listReviews(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(addReview((await ctx.params).brand, r.body), "review");
});
