// POST /api/short-reels/reels/[id]/approve - the person approves the reel: Download and Schedule open up.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { ownerRoute } from "@/lib/workspace-guard";
import { answer } from "@/lib/short-reels/http";
import { approveReel } from "@/lib/short-reels/pipeline";

export const POST = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await ctx.params;
  return answer(approveReel(id), "reel", (r) => ({ status: r.status }));
});
