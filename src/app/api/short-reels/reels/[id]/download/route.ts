// GET /api/short-reels/reels/[id]/download - the address of the finished MP4 (and the cover), only once the reel exists. The file is served by /api/uploads with range support.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getReel } from "@/lib/short-reels/store";

export const GET = ownerRoute(async (_request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await ctx.params;
  const r = getReel(id);
  if (!r) return failure({ error: "Reel not found.", code: "not_found", status: 404 });
  if (!r.file) return failure({ error: "This reel has no video yet.", code: "conflict", status: 409 });
  const name = `${(r.title || "reel").replace(/[^\w\- ]+/g, "").trim().slice(0, 50) || "reel"}.mp4`;
  return done({ ok: true, url: `/api/uploads/${r.file}`, fileName: name, thumbUrl: r.thumb ? `/api/uploads/${r.thumb}` : null, thumbWideUrl: r.thumbWide ? `/api/uploads/${r.thumbWide}` : null });
});
