// GET /api/w/:slug/chat?since=<ms>&sid=<session> — other visitors' chat messages, so every
// viewer's chat shows up live. Public by design (the webinar room is public); only the
// message text and display name are returned — never emails or session ids.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { getWebinarBySlug, listChatSince } from "@/lib/webinars/store";
import { publicRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  await connection();
  const { slug } = await params;
  const w = getWebinarBySlug(slug);
  if (!w || w.status !== "live") return NextResponse.json({ ok: false }, { status: 404 });
  const q = request.nextUrl.searchParams;
  const since = Number(q.get("since"));
  const sid = (q.get("sid") ?? "").slice(0, 60);
  const messages = listChatSince(w.id, Number.isFinite(since) ? since : Date.now() - 90_000, sid).map((e) => ({
    id: e.id,
    name: e.name ?? "",
    text: e.text ?? "",
  }));
  return NextResponse.json({ ok: true, now: Date.now(), messages });
}

// Public page: runs inside the workspace that owns this name (see lib/workspace-guard.ts).
const owning = async (_request: unknown, ctx: { params: Promise<{ slug: string }> }) => { const { slug } = await ctx.params; return () => getWebinarBySlug(slug); };
export const GET = publicRoute(owning, GET_);
