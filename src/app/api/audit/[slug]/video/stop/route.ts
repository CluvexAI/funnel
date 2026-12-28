// POST /api/audit/[slug]/video/stop — "don't send me more": the person who was sent this video asks not to be messaged again.
// Their email and number go on the sender's do-not-contact list and the 3-day reminder is cancelled.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientKey, allowed, allowedForVideo, projectOfSlug, stopMessages } from "@/lib/vsl/watch";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

async function POST_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  if (!allowedForVideo(slug, "stop", 30)) return NextResponse.json({ ok: false, error: "Too many requests. Try again in a minute." }, { status: 429 });
  if (!allowed(`s:${clientKey(request.headers)}`, 10)) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429 });
  return stopMessages(slug) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: "This link isn't valid." }, { status: 404 });
}

const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => projectOfSlug(slug); };
export const POST = publicRoute(owning, POST_);
