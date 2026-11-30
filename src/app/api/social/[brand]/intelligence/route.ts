// GET /api/social/[brand]/intelligence - patterns in the published posts (days, hours, formats, hashtags) and, when results are entered, the posts that got most engagement.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrand } from "@/lib/social/http";
import { intelligence } from "@/lib/social/store-more";

export const GET = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, ...intelligence(brand) });
});
