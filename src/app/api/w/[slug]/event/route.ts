// POST /api/w/:slug/event — visitor analytics + chat messages.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { getWebinarBySlug, recordEvent } from "@/lib/webinars/store";
import type { WebinarEventType } from "@/lib/webinars/shared";
import { publicRoute } from "@/lib/workspace-guard";

const TYPES: WebinarEventType[] = ["view", "join", "complete", "offer_view", "offer_click", "chat"];

async function POST_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await params;
  const w = getWebinarBySlug(slug);
  if (!w) return NextResponse.json({ ok: false }, { status: 404 });
  let body: { type?: unknown; sessionId?: unknown; name?: unknown; text?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  const type = TYPES.find((t) => t === body.type);
  if (!type) return NextResponse.json({ ok: false, error: "Unknown event." }, { status: 400 });
  const text = type === "chat" && typeof body.text === "string" ? body.text.trim().slice(0, 300) : undefined;
  if (type === "chat" && !text) return NextResponse.json({ ok: false, error: "Empty message." }, { status: 400 });
  recordEvent({
    webinarId: w.id,
    type,
    sessionId: typeof body.sessionId === "string" ? body.sessionId.slice(0, 60) : "anon",
    name: typeof body.name === "string" ? body.name.slice(0, 80) : undefined,
    text,
  });
  return NextResponse.json({ ok: true });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getWebinarBySlug(slug); };
export const POST = publicRoute(owning, POST_);
