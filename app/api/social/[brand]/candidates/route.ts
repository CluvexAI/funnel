// GET /api/social/[brand]/candidates - the drafts the employee wrote (newest first), each with its critic notes, score and any rule it breaks.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { listCandidates } from "@/lib/social-ai/store";

export const GET = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const brand = (await ctx.params).brand;
  return unknownBrandAi(brand) ?? done({ ok: true, candidates: listCandidates(brand) });
});
