// GET /api/social/[brand]/results - the results (likes, comments, impressions) saved per post.
// POST { postId, likes, comments, impressions } - enter the results of a published post by hand. POST { accountId, followers } - today's follower count of an account.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond, unknownBrand } from "@/lib/social/http";
import { listResults, recordFollowers, recordResult } from "@/lib/social/store-more";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, results: listResults(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const brand = (await ctx.params).brand;
  if (typeof r.body.accountId === "string") return respond(recordFollowers(brand, r.body.accountId, r.body.followers), "snapshot");
  return respond(recordResult(brand, String(r.body.postId ?? ""), r.body), "result");
});
