// GET /api/social/[brand]/product - the product details (step 2). PATCH { description, features?, benefits? } - save them.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { reply, unknownBrandAi } from "@/lib/social-ai/http";
import { getProduct, saveProduct } from "@/lib/social-ai/store";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrandAi(brand) ?? done({ ok: true, product: getProduct(brand) });
});

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return reply(saveProduct((await ctx.params).brand, r.body), "product");
});
