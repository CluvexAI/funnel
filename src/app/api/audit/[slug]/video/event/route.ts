// POST /api/audit/[slug]/video/event {event} — counts one thing the visitor did with the video (opened, played, reached 25/50/75 %, finished, clicked the button).
// Counts only: nothing that identifies the visitor is stored. Limited per address so a script cannot inflate the numbers.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientKey, allowed, allowedForVideo, isWatchEvent, projectOfSlug, recordEvent } from "@/lib/vsl/watch";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

async function POST_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const { slug } = await ctx.params;
  if (!allowedForVideo(slug, "event", 300)) return NextResponse.json({ ok: false, error: "Too many requests. Try again in a minute." }, { status: 429 });
  if (!allowed(`e:${clientKey(request.headers)}`, 40)) return NextResponse.json({ ok: false, error: "Too many requests." }, { status: 429 });
  let body: unknown = null;
  try { body = await request.json(); } catch { /* an empty body is handled below */ }
  const event = (body as { event?: unknown } | null)?.event;
  if (!isWatchEvent(event)) return NextResponse.json({ ok: false, error: "Unknown event." }, { status: 400 });
  return recordEvent(slug, event) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: "This video isn't available." }, { status: 404 });
}

const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => projectOfSlug(slug); };
export const POST = publicRoute(owning, POST_);
