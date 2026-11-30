// GET /api/social/[brand]/ai-settings - weekly auto-suggest, the opportunity weights, the quality and tone thresholds, the banned claims. PATCH - change them.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { reply, unknownBrandAi } from "@/lib/social-ai/http";
import { getSettings, patchSettings } from "@/lib/social-ai/store";

type Ctx = { params: Promise<{ brand: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrandAi(brand) ?? done({ ok: true, settings: getSettings(brand) });
});

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  return reply(patchSettings((await ctx.params).brand, r.body), "settings");
});
