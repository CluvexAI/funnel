// GET/PATCH/DELETE /api/webinars/:id — owner editor endpoints.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sanitizePatch } from "@/lib/webinars/shared";
import type { BroadcastAction } from "@/lib/webinars/shared";
import { broadcastAction, deleteWebinar, getStats, getWebinar, listChat, updateWebinar } from "@/lib/webinars/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const notFound = () => NextResponse.json({ ok: false, error: "Webinar not found." }, { status: 404 });

async function GET_(_req: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  const webinar = getWebinar(id);
  if (!webinar) return notFound();
  return NextResponse.json({ ok: true, webinar, stats: getStats(id), chat: listChat(id) });
}

async function PATCH_(request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  let body: unknown;
  try { body = await request.json(); } catch { body = {}; }
  // Broadcast controls: go_live | pause | resume | end (the shared live clock).
  const action = (body as { action?: unknown })?.action;
  if (action === "go_live" || action === "pause" || action === "resume" || action === "end") {
    const current = getWebinar(id);
    if (!current) return notFound();
    if ((action === "go_live" || action === "resume") && !current.youtubeUrl.trim()) {
      return NextResponse.json({ ok: false, error: "Add a YouTube video URL before going live." }, { status: 400 });
    }
    const webinar = broadcastAction(id, action as BroadcastAction);
    return webinar ? NextResponse.json({ ok: true, webinar }) : notFound();
  }
  const patch = sanitizePatch(body);
  if (patch.status === "live") {
    const current = getWebinar(id);
    if (!current) return notFound();
    const merged = { ...current, ...patch };
    if (!merged.youtubeUrl.trim()) {
      return NextResponse.json({ ok: false, error: "Add a YouTube video URL before going live." }, { status: 400 });
    }
  }
  const webinar = updateWebinar(id, patch);
  if (!webinar) return notFound();
  return NextResponse.json({ ok: true, webinar });
}

async function DELETE_(_req: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const { id } = await params;
  return deleteWebinar(id) ? NextResponse.json({ ok: true }) : notFound();
}

export const GET = ownerRoute(GET_);
export const PATCH = ownerRoute(PATCH_);
export const DELETE = ownerRoute(DELETE_);
