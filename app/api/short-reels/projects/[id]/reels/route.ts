// GET /api/short-reels/projects/[id]/reels - the reels: status, loops, goal match, scores, top text, post copy, and the addresses of the video and covers.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { notFound, publicReels } from "@/lib/short-reels/http";
import { reelCounts } from "@/lib/short-reels/schedule";
import { getProject } from "@/lib/short-reels/store";

export const GET = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await ctx.params;
  if (!getProject(id)) return notFound();
  return done({ ok: true, reels: publicReels(id), counts: reelCounts(id) });
});
