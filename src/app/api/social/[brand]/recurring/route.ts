// GET /api/social/[brand]/recurring - the recurring rules. POST { caption, accountIds, frequency, startsAt, endsAt?, link?, mediaUrls?, type? } - make one.
// A rule makes its posts two weeks ahead, as ordinary scheduled posts that can be edited one by one.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { createRecurring, listRecurring } from "@/lib/social/store-content";
import { respond, unknownBrand } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, rules: listRecurring(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(createRecurring((await ctx.params).brand, r.body), "rule");
});
