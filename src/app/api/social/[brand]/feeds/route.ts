// GET /api/social/[brand]/feeds - RSS feeds. POST { url, accountIds, frequency: "hourly" | "daily" } - add one. New items become posts waiting for approval.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond, unknownBrand } from "@/lib/social/http";
import { createFeed, listFeeds } from "@/lib/social/store-more";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, feeds: listFeeds(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(createFeed((await ctx.params).brand, r.body), "feed");
});
