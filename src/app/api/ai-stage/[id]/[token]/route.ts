// The slide the bot is sharing, read by the stage page every second. Public, but the address carries a per-meeting signed token that lapses after a few
// hours, so only the bot we sent (given this address) can read it, and the answer holds the slide text only, never the agent's notes.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { verifyStageToken } from "@/lib/ai-meeting/consent";
import { demoFrame, getMeeting, stageView } from "@/lib/ai-meeting/store";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string; token: string }> };
const reply = (status: number, body: object): Response => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const GET = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const { id } = await params; return () => getMeeting(id); },
  async (request: NextRequest, { params }: Ctx) => {
    await connection();
    const { id, token } = await params;
    if (!verifyStageToken(id, token)) return reply(404, { ok: false });
    const view = stageView(id);
    if (!view) return reply(404, { ok: false });
    const since = request.nextUrl.searchParams.get("frame");
    if (since !== null) { // the live demo's picture: the newest one after number `since`, or 204 when nothing new came in time
      const f = view.demo ? await demoFrame(id, Math.max(0, Number(since) || 0), 12_000) : null;
      return f ? new Response(new Uint8Array(f.bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Frame-Seq": String(f.seq) } }) : new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    return reply(200, { ok: true, live: view.live, slide: view.slide, demo: view.demo });
  },
);
