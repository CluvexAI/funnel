// POST /api/short-reels/projects/[id]/approve-all - approve every reel that is waiting in review (a reel that needs a human look is approved too: this is the person looking).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { notFound } from "@/lib/short-reels/http";
import { approveAll } from "@/lib/short-reels/pipeline";
import { getProject } from "@/lib/short-reels/store";

export const POST = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await ctx.params;
  if (!getProject(id)) return notFound();
  return done({ ok: true, approved: approveAll(id) });
});
