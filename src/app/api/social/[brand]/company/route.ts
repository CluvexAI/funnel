// GET /api/social/[brand]/company - the company details (step 1 of the audience wizard). PATCH { productName, companyName, companyDescription, websiteUrl?, language? } - save them.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { reply, unknownBrandAi } from "@/lib/social-ai/http";
import { getCompany, saveCompany } from "@/lib/social-ai/store";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrandAi(brand) ?? done({ ok: true, company: getCompany(brand) });
});

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return reply(saveCompany((await ctx.params).brand, r.body), "company");
});
