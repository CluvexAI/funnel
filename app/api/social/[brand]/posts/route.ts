// GET /api/social/[brand]/posts - the planner list: ?from&to&status&type&platform&accounts&q&page&pageSize (server-side filters and paging).
// POST - a new post { caption, link?, mediaUrls?, type?, accountIds?, scheduledAt?, submit? }: scheduled when it has accounts and a date, a draft otherwise,
// or waiting for approval when submit is true.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { createPost, listPosts, listPostsAll } from "@/lib/social/store";
import { filtersFromQuery, respond, unknownBrand } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  const q = filtersFromQuery(request.nextUrl.searchParams);
  if (request.nextUrl.searchParams.get("all") === "1") return unknownBrand(brand) ?? done({ ok: true, items: listPostsAll(brand, q.filters) });
  return unknownBrand(brand) ?? done({ ok: true, ...listPosts(brand, q.filters, q.page) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(createPost((await ctx.params).brand, r.body), "post");
});
