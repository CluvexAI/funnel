// The public side of a Cluvex meeting room (AI Meeting). Guests have no account: the address itself carries a signed, expiring token for one meeting.
// GET  status              is the meeting waiting for its host, live, or over (so the join page can say so before asking for the microphone)
// GET  poll?peer=&since=   what happened since (long poll), plus call-setup messages for this browser
// GET  clip?id=            one piece of the AI's voice (audio)
// GET  photo               the persona's picture for its tile
// POST join | signal | say | share | speech | frame | leave
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { roomTokenSigned, verifyRoomToken } from "@/lib/ai-meeting/consent";
import { readMedia } from "@/lib/ai-meeting/media";
import * as room from "@/lib/ai-meeting/room";
import { iceServers } from "@/lib/ai-meeting/turn";
import { botName } from "@/lib/ai-meeting/types";
import { demoFrame, getMeeting, getPersona, roomAccess, roomLine, roomPeer, roomShare } from "@/lib/ai-meeting/store";
import { currentWorkspace, runInWorkspace } from "@/lib/workspace-context";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string; token: string; action: string }> };
const reply = (status: number, body: object): Response => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const MAX_BODY = 70_000, MAX_FRAME_BODY = room.MAX_FRAME_CHARS + 2_000;

// A person can not flood the AI: a few lines every few seconds.
const lastSays = new Map<string, number[]>();
function allowSay(peer: string, now = Date.now()): boolean {
  const a = (lastSays.get(peer) ?? []).filter((t) => now - t < 6000);
  if (a.length >= 8) { lastSays.set(peer, a); return false; }
  a.push(now); lastSays.set(peer, a);
  if (lastSays.size > 500) for (const k of [...lastSays.keys()].slice(0, 100)) lastSays.delete(k);
  return true;
}

const lookup = async (_request: NextRequest, { params }: Ctx) => { const { id } = await params; return () => getMeeting(id); };

async function open(params: Ctx["params"]): Promise<{ id: string; action: string } | null> {
  const { id, token, action } = await params;
  // Joining needs an unexpired link. Everything else only needs a valid one, so a meeting that runs past the link's 12 hours keeps going for the people in it.
  if (action === "join" ? !verifyRoomToken(id, token) : !roomTokenSigned(id, token)) return null;
  const m = getMeeting(id);
  if (!m || m.platform !== "cluvex") return null;
  return { id, action };
}

export const GET = publicRoute(lookup, async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const o = await open(params);
  if (!o) return reply(404, { ok: false, error: "This meeting link is not valid or has expired." });
  const q = request.nextUrl.searchParams;
  if (o.action === "status") { const a = roomAccess(o.id); return a ? reply(200, { ok: true, ...a }) : reply(404, { ok: false }); }
  if (o.action === "poll") {
    const peer = q.get("peer") ?? "";
    const since = Math.max(0, Number(q.get("since")) || 0);
    const r = await room.poll(o.id, peer, since);
    return reply(r.ok ? 200 : 410, r);
  }
  if (o.action === "clip") {
    const c = room.getClip(o.id, q.get("id") ?? "");
    if (!c) return reply(404, { ok: false });
    return new Response(new Uint8Array(c.bytes), { headers: { "Content-Type": c.mime, "Cache-Control": "private, max-age=600" } });
  }
  if (o.action === "demoframe") { // the live demo's picture, for people in the room: newest after number `since`, or 204
    if (!room.nameOf(o.id, q.get("peer") ?? "")) return reply(410, { ok: false });
    const f = await demoFrame(o.id, Math.max(0, Number(q.get("since")) || 0), 12_000);
    return f ? new Response(new Uint8Array(f.bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Frame-Seq": String(f.seq) } }) : new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
  if (o.action === "photo") {
    const m = getMeeting(o.id)!;
    const p = getPersona(m.personaId);
    const media = p?.media?.photo ? readMedia(p.id, "photo") : null;
    if (!media) return reply(404, { ok: false });
    return new Response(new Uint8Array(media.bytes), { headers: { "Content-Type": media.mime, "Cache-Control": "private, max-age=300" } });
  }
  return reply(404, { ok: false });
});

export const POST = publicRoute(lookup, async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const o = await open(params);
  if (!o) return reply(404, { ok: false, error: "This meeting link is not valid or has expired." });
  const raw = await request.text();
  if (raw.length > (o.action === "frame" ? MAX_FRAME_BODY : MAX_BODY)) return reply(413, { ok: false, error: "Too big." });
  let b: Record<string, unknown> = {};
  try { const j = JSON.parse(raw || "{}"); if (j && typeof j === "object") b = j as Record<string, unknown>; } catch { return reply(400, { ok: false, error: "Not valid." }); }
  const peer = typeof b.peer === "string" ? b.peer.slice(0, 40) : "";
  const m = getMeeting(o.id)!;

  if (o.action === "join") {
    if (m.state !== "live" && m.state !== "paused") return reply(409, { ok: false, error: m.state === "ended" ? "This meeting has ended." : "The AI has not joined yet. Try again in a moment." });
    if (!room.roomOpen(o.id)) { const rp = getPersona(m.personaId); room.openRoom(o.id, rp ? botName(rp) : "AI"); } // the server restarted while the meeting was live: open the room again
    const r = room.join(o.id, b.name);
    if (!r.ok) return reply(409, r);
    roomPeer(o.id, "join", r.name);
    const p = getPersona(m.personaId);
    return reply(200, { ...r, title: m.title, language: p?.language ?? "English", hasPhoto: Boolean(p?.media?.photo), iceServers: await iceServers() });
  }
  if (!peer || !room.nameOf(o.id, peer)) return reply(410, { ok: false, error: "You are no longer in the room." });
  if (o.action === "signal") return reply(200, { ok: room.signal(o.id, peer, typeof b.to === "string" ? b.to : "", b.data) });
  if (o.action === "share") {
    const on = b.on === true;
    const ok = room.share(o.id, peer, on, typeof b.streamId === "string" ? b.streamId : undefined);
    if (ok) roomShare(o.id, room.nameOf(o.id, peer) ?? "Guest", on);
    return reply(200, { ok });
  }
  if (o.action === "speech") { room.setSpeech(o.id, b.busy === true); return reply(200, { ok: true }); }
  if (o.action === "frame") { const why = room.frame(o.id, peer, b.image); return reply(why ? 400 : 200, { ok: !why, error: why ?? undefined }); }
  if (o.action === "leave") {
    const name = room.leave(o.id, peer);
    if (name) roomPeer(o.id, "leave", name);
    return reply(200, { ok: true });
  }
  if (o.action === "say") {
    const text = typeof b.text === "string" ? b.text.replace(/\s+/g, " ").trim().slice(0, 500) : "";
    if (!text) return reply(200, { ok: false });
    if (!allowSay(peer)) return reply(429, { ok: false, error: "Slow down a little." });
    const typed = b.typed === true;
    const name = room.nameOf(o.id, peer)!;
    if (typed) room.chat(o.id, peer, text);
    const ws = currentWorkspace();
    void runInWorkspace(ws, async () => roomLine(o.id, name, text, typed));
    return reply(200, { ok: true });
  }
  return reply(404, { ok: false });
});
