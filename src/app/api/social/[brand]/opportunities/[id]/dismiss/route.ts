// POST /api/social/[brand]/opportunities/[id]/dismiss - hide an idea.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { ownerRoute } from "@/lib/workspace-guard";
import { reply } from "@/lib/social-ai/http";
import { setOpportunityStatus } from "@/lib/social-ai/store";

export const POST = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ brand: string; id: string }> }) => {
  await connection();
  const { brand, id } = await ctx.params;
  return reply(setOpportunityStatus(brand, id, "dismissed"), "opportunity");
});
