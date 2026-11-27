// GET /api/social/[brand]/categories - category queues. POST { name, slots: [{ day: 0-6, time: "HH:MM" }], colour?, recycle? } - make one.
// Slots are in UTC. A post put in a category gets its next free slot.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond, unknownBrand } from "@/lib/social/http";
import { createCategory, listCategories } from "@/lib/social/store-more";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrand(brand) ?? done({ ok: true, categories: listCategories(brand) });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(createCategory((await ctx.params).brand, r.body), "category");
});
