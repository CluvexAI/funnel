// Live transcript lines from the meeting service (Recall). The address carries a per-meeting signature, so only a bot we
// sent in can post here. The line is added to the meeting; when the persona should answer, it answers in the meeting chat.
// The reply is made after this call returns, so the meeting service gets its 200 at once.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { verifyHookSignature } from "@/lib/ai-meeting/consent";
import { parseParticipantEvent, parseTranscriptEvent, verifyRecallRequest } from "@/lib/ai-meeting/recall";
import { bufferLine, getMeeting, noteParticipant } from "@/lib/ai-meeting/store";
import { currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string; sig: string }> };
const reply = (status: number, body: object): Response => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export const POST = publicRoute(
  async (_request: NextRequest, { params }: Ctx) => { const { id } = await params; return () => getMeeting(id); },
  async (request: NextRequest, { params }: Ctx) => {
    await connection();
    const { id, sig } = await params;
    if (!verifyHookSignature(id, sig)) return reply(404, { ok: false });
    const m = getMeeting(id);
    if (!m) return reply(404, { ok: false });
    // Not readJson: the meeting service is not our own site, so the same-site check would refuse it.
    const raw = await request.text();
    // With the workspace verification secret set (RECALL_WEBHOOK_SECRET), only requests Recall itself signed are accepted.
    const secret = process.env.RECALL_WEBHOOK_SECRET?.trim();
    if (secret && !verifyRecallRequest(secret, request.headers, raw)) return reply(401, { ok: false });
    let body: unknown = null;
    try { body = JSON.parse(raw); } catch { /* not json: ignored below */ }
    const ev = parseTranscriptEvent(body);
    if (!ev) {
      // Someone joined, left or started or stopped sharing a screen. Always answered 200: Recall gives up on an address that keeps failing.
      const pe = parseParticipantEvent(body);
      if (pe && pe.botId === m.botId) noteParticipant(id, pe.kind, pe.name, pe.at);
      return reply(200, { ok: true, ignored: !pe });
    }
    if (ev.botId !== m.botId) return reply(200, { ok: true, ignored: true });
    // Pieces are joined into whole sentences first (see bufferLine), then answered in the right workspace.
    const ws = currentWorkspace();
    bufferLine(id, ev.speaker, ev.text, (job) => runInWorkspace(ws, job));
    return reply(200, { ok: true });
  },
);
