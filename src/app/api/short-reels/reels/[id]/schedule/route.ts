// POST /api/short-reels/reels/[id]/schedule { brandId, platforms, publishAt (ms), title?, description?, hashtags?, firstComment? } - schedule an approved reel as a post in Social Media (Instagram Reels).
// YouTube Shorts cannot be posted from Social Media yet: the answer says so and the reel is downloaded instead.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { answer } from "@/lib/short-reels/http";
import { scheduleReel } from "@/lib/short-reels/schedule";
import { PLATFORM_KEYS, type ReelPlatform } from "@/lib/short-reels/shared";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await ctx.params;
  const b = r.body;
  const platforms = (Array.isArray(b.platforms) ? b.platforms : []).filter((p): p is ReelPlatform => (PLATFORM_KEYS as readonly unknown[]).includes(p));
  const publishAt = Number(b.publishAt);
  if (!platforms.length) return failure({ error: "Choose a platform.", code: "invalid", status: 400 });
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : undefined);
  return answer(scheduleReel(id, {
    brandId: typeof b.brandId === "string" ? b.brandId : "", platforms, publishAt, title: str(b.title, 100), description: str(b.description, 2000),
    hashtags: Array.isArray(b.hashtags) ? b.hashtags.filter((h): h is string => typeof h === "string").slice(0, 12) : undefined, firstComment: str(b.firstComment, 500),
  }), "result", (v) => v);
});
