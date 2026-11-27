// POST /api/short-reels/reels/[id]/thumbnail/regenerate - another frame and title for the cover. Costs 1 credit.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { notFound, publicReels } from "@/lib/short-reels/http";
import { regenerateThumbnail } from "@/lib/short-reels/pipeline";
import { getReel } from "@/lib/short-reels/store";

export const POST = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await ctx.params;
  const reel = getReel(id);
  if (!reel) return notFound("Reel");
  const m = await metered(currentWorkspace(), "short-reels", async () => {
    const out = await regenerateThumbnail(id);
    if (!out.ok) throw Object.assign(new Error(out.error), { status: out.status });
    return true;
  }, { units: 1 }).catch((e: Error & { status?: number }) => ({ ok: false as const, status: (e.status ?? 409) as 402 | 429, code: "conflict" as const, error: e.message }));
  if (!m.ok) return failure({ error: m.error, code: m.code, status: m.status });
  return done({ ok: true, reels: publicReels(reel.projectId) });
});
