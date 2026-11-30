// PATCH /api/social/brands/[id] - edit a brand. DELETE - remove it with its accounts, groups and posts (the last brand stays).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { deleteBrand, updateBrand } from "@/lib/social/store";
import { purgeBrandAi } from "@/lib/social-ai/store";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return respond(updateBrand((await ctx.params).id, r.body), "brand");
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const id = (await ctx.params).id;
  const out = deleteBrand(id);
  if (out.ok) purgeBrandAi(id); // the audience profiles, voice card and drafts go with the brand
  return out.ok ? done({ ok: true }) : respond(out, "brand");
});
