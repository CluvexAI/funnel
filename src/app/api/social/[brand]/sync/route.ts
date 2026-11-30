// POST /api/social/[brand]/sync - pull in the results, comments and follower counts of the brand's real accounts now (the Refresh buttons). Limited to 6 a minute per brand.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { unknownBrand } from "@/lib/social/http";
import { syncBrand } from "@/lib/social/sync";
import { tooMany } from "@/lib/social/throttle";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const brand = (await ctx.params).brand;
  const missing = unknownBrand(brand);
  if (missing) return missing;
  if (tooMany(`sync:${brand}`, 6, 60_000)) return failure({ error: "Syncing too often. Try again in a minute.", code: "rate_limited", status: 429 });
  const r = await syncBrand(brand, Date.now(), true);
  return done({ ok: true, ...r });
});
