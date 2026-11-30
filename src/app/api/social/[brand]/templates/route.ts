// GET /api/social/[brand]/templates - saved post templates. POST { name, caption, link?, type? } - save one.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { createTemplate, listTemplates } from "@/lib/social/store-content";
import { respond, unknownBrand } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, templates: listTemplates(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(createTemplate((await ctx.params).brand, r.body), "template");
});
