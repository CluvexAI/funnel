// GET /api/audit/[slug]/video — the public video sales letter a business owner opens from the link they were sent. Anyone with the link can
// read it; only what the page shows is returned (no ids, no email or phone, no script). A wrong slug and a slug with no finished video look the same.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientKey, allowed, allowedForVideo, projectOfSlug, publicVideo } from "@/lib/vsl/watch";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

async function GET_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  if (!allowedForVideo(slug, "get", 600)) return NextResponse.json({ ok: false, error: "Too many requests. Try again in a minute." }, { status: 429 });
  if (!allowed(`v:${clientKey(request.headers)}`, 120)) return NextResponse.json({ ok: false, error: "Too many requests. Try again in a minute." }, { status: 429 });
  const v = publicVideo(slug);
  if (!v) return NextResponse.json({ ok: false, error: "This video isn't available." }, { status: 404 });
  return NextResponse.json({ ok: true, video: v }, { headers: { "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" } });
}

const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => projectOfSlug(slug); };
export const GET = publicRoute(owning, GET_);
