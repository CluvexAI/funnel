// The animated face of the AI Meeting bot (the page Recall shows as the bot's camera). Public, but the address carries the same signed, expiring per-meeting token as the slide page.
// GET feed?since=N   the voice clips the AI has to say after number N, and the persona's mouth position (asking counts as the page being present)
// GET clip?id=       one voice clip (audio)
// GET photo          the persona's face photo
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { verifyStageToken } from "@/lib/ai-meeting/consent";
import { faceClip, faceFeed } from "@/lib/ai-meeting/face";
import { cleanMouth } from "@/lib/ai-meeting/face-math";
import { readMedia } from "@/lib/ai-meeting/media";
import { getMeeting, getPersona } from "@/lib/ai-meeting/store";
import { botName } from "@/lib/ai-meeting/types";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string; token: string; action: string }> };
const reply = (status: number, body: object): Response => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const GET = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const { id } = await params; return () => getMeeting(id); },
  async (request: NextRequest, { params }: Ctx) => {
    await connection();
    const { id, token, action } = await params;
    if (!verifyStageToken(id, token)) return reply(404, { ok: false });
    const m = getMeeting(id);
    if (!m || !m.faceOn) return reply(404, { ok: false });
    const p = getPersona(m.personaId);
    if (!p) return reply(404, { ok: false });
    if (action === "feed") {
      const since = Math.max(0, Number(request.nextUrl.searchParams.get("since")) || 0);
      const feed = faceFeed(id, since);
      return reply(200, { ok: true, live: m.state === "live" || m.state === "paused" || m.state === "joining", name: botName(p), mouth: cleanMouth(p.mouth), seq: feed.seq, items: feed.items });
    }
    if (action === "clip") {
      const c = faceClip(id, request.nextUrl.searchParams.get("id") ?? "");
      return c ? new Response(new Uint8Array(c.bytes), { headers: { "Content-Type": c.mime, "Cache-Control": "private, max-age=600" } }) : reply(404, { ok: false });
    }
    if (action === "photo") {
      const media = p.media?.photo ? readMedia(p.id, "photo") : null;
      return media ? new Response(new Uint8Array(media.bytes), { headers: { "Content-Type": media.mime, "Cache-Control": "private, max-age=300" } }) : reply(404, { ok: false });
    }
    return reply(404, { ok: false });
  },
);
