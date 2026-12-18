// AI Meeting: Cluvex's own meeting room, with no outside meeting service. People open an invite link and talk over WebRTC (peer to peer, one
// connection between every two people). This file is the server's part: who is in the room, the messages the browsers pass to each other to set
// up those connections (signals), and the events everybody sees (chat, the AI speaking, the slide on screen, someone sharing their screen).
// Kept in memory on purpose: a room only matters while it is open. The meeting record (transcript, minutes) lives in the store as for any meeting.

import { randomBytes } from "node:crypto";

export const ROOM_PREFIX = "room_";
export const isRoomBot = (botId: string | undefined): boolean => Boolean(botId && botId.startsWith(ROOM_PREFIX));
export const roomBotId = (meetingId: string): string => `${ROOM_PREFIX}${meetingId}`;
export const meetingOfBot = (botId: string): string => botId.slice(ROOM_PREFIX.length);

export const MAX_PEERS = 8;
const STALE_MS = 25_000;      // a browser that has not polled for this long has gone away
const KEEP_EVENTS = 300;
const CLIP_KEEP = 24, CLIP_MS = 10 * 60_000, CLIP_MAX_BYTES = 6 * 1024 * 1024;
const MAX_SIGNAL_BYTES = 60_000, MAX_QUEUE = 200;

/** The live demo on the shared stage: its name and how far along it is. Null: no demo is shown. */
export interface DemoView { title: string; step: number; total: number; state: string }
export interface SlideView { index: number; total: number; title: string; bullets: string[]; image?: string; deck: string }
export type RoomEvent =
  | { seq: number; t: number; kind: "join" | "leave"; peer: string; name: string }
  | { seq: number; t: number; kind: "chat"; from: string; text: string; ai?: boolean }
  | { seq: number; t: number; kind: "ai-say"; text: string; clip?: string; mute?: boolean }
  | { seq: number; t: number; kind: "slide"; slide: SlideView | null }
  | { seq: number; t: number; kind: "demo"; demo: DemoView | null }
  | { seq: number; t: number; kind: "share"; peer: string; on: boolean; streamId?: string }
  | { seq: number; t: number; kind: "ended" };
type NewEvent = RoomEvent extends infer E ? (E extends { seq: number; t: number } ? Omit<E, "seq" | "t"> : never) : never;
export interface Peer { id: string; name: string; joinedAt: number; lastSeen: number; sharing?: string }
export interface Signal { from: string; data: unknown }
interface Clip { bytes: Buffer; mime: string; at: number }
interface Room {
  meetingId: string; aiName: string; openedAt: number; seq: number; closed: boolean;
  peers: Map<string, Peer>; signals: Map<string, Signal[]>; events: RoomEvent[]; clips: Map<string, Clip>;
  slide: SlideView | null; demo: DemoView | null; lastHuman: number; waiters: Set<() => void>;
  speech: { busy: boolean; at: number }; // is a browser in the room still speaking the AI's lines (it says so every few seconds while it is)
  screen: { peer: string; data: string; at: number } | null; // the last picture of a person's shared screen, for the AI to look at
}
const g = globalThis as unknown as { __cluvexRooms?: Map<string, Room> };
const rooms = (): Map<string, Room> => (g.__cluvexRooms ??= new Map());
const rid = (n = 6): string => randomBytes(n).toString("base64url");

export function openRoom(meetingId: string, aiName: string, now = Date.now()): void {
  const old = rooms().get(meetingId);
  if (old && !old.closed) { old.aiName = aiName; return; }
  rooms().set(meetingId, { meetingId, aiName, openedAt: now, seq: 0, closed: false, peers: new Map(), signals: new Map(), events: [], clips: new Map(), slide: null, demo: null, lastHuman: now, waiters: new Set(), speech: { busy: false, at: 0 }, screen: null });
}
/** The room, made again if the server restarted while the meeting was still live. */
function room(meetingId: string, aiName = "AI"): Room {
  let r = rooms().get(meetingId);
  if (!r) { openRoom(meetingId, aiName); r = rooms().get(meetingId)!; }
  return r;
}
export const roomOpen = (meetingId: string): boolean => { const r = rooms().get(meetingId); return Boolean(r && !r.closed); };

function wake(r: Room): void { for (const w of [...r.waiters]) w(); }
function push(r: Room, e: NewEvent, now = Date.now()): RoomEvent {
  const ev = { ...e, seq: ++r.seq, t: now } as RoomEvent;
  r.events.push(ev);
  if (r.events.length > KEEP_EVENTS) r.events = r.events.slice(-KEEP_EVENTS);
  wake(r);
  return ev;
}
function reap(r: Room, now: number): void {
  for (const p of [...r.peers.values()]) if (now - p.lastSeen > STALE_MS) dropPeer(r, p.id, now);
}
function dropPeer(r: Room, id: string, now: number): void {
  const p = r.peers.get(id);
  if (!p) return;
  r.peers.delete(id); r.signals.delete(id);
  if (r.screen?.peer === id) r.screen = null;
  if (p.sharing) push(r, { kind: "share", peer: id, on: false }, now);
  push(r, { kind: "leave", peer: id, name: p.name }, now);
  r.lastHuman = now;
}

// A guest can not call themselves "(AI)": lines from names ending that way are treated as the AI's own and never answered.
const cleanName = (s: unknown): string => String(s ?? "").replace(/[\u0000-\u001f<>]/g, "").replace(/\(\s*AI\s*\)/gi, "").replace(/\s+/g, " ").trim().slice(0, 40) || "Guest";

export type JoinResult = { ok: true; peer: string; name: string; seq: number; aiName: string; peers: { id: string; name: string; sharing?: string }[]; slide: SlideView | null; demo: DemoView | null; chat: RoomEvent[] } | { ok: false; error: string };
export function join(meetingId: string, name: unknown, now = Date.now()): JoinResult {
  const r = rooms().get(meetingId);
  if (!r || r.closed) return { ok: false, error: "This meeting has not started or has ended." };
  reap(r, now);
  if (r.peers.size >= MAX_PEERS) return { ok: false, error: `The room is full (${MAX_PEERS} people).` };
  const peer = rid(8), nm = cleanName(name);
  const others = [...r.peers.values()].map((p) => ({ id: p.id, name: p.name, sharing: p.sharing }));
  r.peers.set(peer, { id: peer, name: nm, joinedAt: now, lastSeen: now });
  r.signals.set(peer, []);
  r.lastHuman = now;
  push(r, { kind: "join", peer, name: nm }, now);
  return { ok: true, peer, name: nm, seq: r.seq, aiName: r.aiName, peers: others, slide: r.slide, demo: r.demo, chat: r.events.filter((e) => e.kind === "chat").slice(-40) };
}
export function leave(meetingId: string, peer: string, now = Date.now()): string | null {
  const r = rooms().get(meetingId);
  const p = r?.peers.get(peer);
  if (!r || !p) return null;
  dropPeer(r, peer, now);
  return p.name;
}
export const nameOf = (meetingId: string, peer: string): string | null => rooms().get(meetingId)?.peers.get(peer)?.name ?? null;

export interface PollResult { ok: boolean; events: RoomEvent[]; signals: Signal[]; peers: { id: string; name: string; sharing?: string }[]; seq: number; ended: boolean }
/** What happened since `since`, for one browser. Waits up to `waitMs` for something new (long polling), so changes arrive at once without a socket. */
export async function poll(meetingId: string, peer: string, since: number, waitMs = 20_000, now = Date.now()): Promise<PollResult> {
  const r = rooms().get(meetingId);
  if (!r) return { ok: false, events: [], signals: [], peers: [], seq: 0, ended: true };
  const p = r.peers.get(peer);
  if (!p) return { ok: false, events: [], signals: [], peers: [], seq: r.seq, ended: r.closed };
  const take = (): PollResult => {
    p.lastSeen = Date.now();
    reap(r, p.lastSeen);
    const events = r.events.filter((e) => e.seq > since);
    const q = r.signals.get(peer) ?? [];
    r.signals.set(peer, []);
    return { ok: true, events, signals: q, peers: [...r.peers.values()].map((x) => ({ id: x.id, name: x.name, sharing: x.sharing })), seq: r.seq, ended: r.closed };
  };
  p.lastSeen = now;
  if (r.closed || r.seq > since || (r.signals.get(peer)?.length ?? 0) > 0 || waitMs <= 0) return take();
  await new Promise<void>((resolve) => {
    const done = (): void => { clearTimeout(t); r.waiters.delete(done); resolve(); };
    const t = setTimeout(done, waitMs);
    r.waiters.add(done);
  });
  return take();
}

/** A message from one browser to another, used to set up the call between them. */
export function signal(meetingId: string, from: string, to: string, data: unknown): boolean {
  const r = rooms().get(meetingId);
  if (!r || !r.peers.has(from) || !r.peers.has(to) || from === to) return false;
  let size = 0;
  try { size = JSON.stringify(data).length; } catch { return false; }
  if (size > MAX_SIGNAL_BYTES) return false;
  const q = r.signals.get(to) ?? [];
  if (q.length >= MAX_QUEUE) q.shift();
  q.push({ from, data });
  r.signals.set(to, q);
  wake(r);
  return true;
}
export function share(meetingId: string, peer: string, on: boolean, streamId?: string): boolean {
  const r = rooms().get(meetingId);
  const p = r?.peers.get(peer);
  if (!r || !p) return false;
  p.sharing = on ? String(streamId ?? "").slice(0, 80) || "screen" : undefined;
  if (!on && r.screen?.peer === peer) r.screen = null;
  push(r, { kind: "share", peer, on, streamId: p.sharing });
  return true;
}
export function chat(meetingId: string, peer: string, text: string): { name: string } | null {
  const r = rooms().get(meetingId);
  const p = r?.peers.get(peer);
  const t = text.replace(/\s+/g, " ").trim().slice(0, 500);
  if (!r || !p || !t) return null;
  push(r, { kind: "chat", from: p.name, text: t });
  return { name: p.name };
}

// ── What the AI sees of a shared screen ─────────────────────────────────────
export const MAX_FRAME_CHARS = 420_000, FRAME_FRESH_MS = 40_000, FRAME_GAP_MS = 1500;
/** Takes a picture of a shared screen from the person who is sharing (a JPEG, base64, with or without the data: prefix). Returns why it was refused, or null. */
export function frame(meetingId: string, peer: string, image: unknown, now = Date.now()): string | null {
  const r = rooms().get(meetingId);
  const p = r?.peers.get(peer);
  if (!r || !p) return "You are not in the room.";
  if (!p.sharing) return "You are not sharing your screen.";
  if (r.screen && r.screen.peer === peer && now - r.screen.at < FRAME_GAP_MS) return "Too many pictures.";
  const data = typeof image === "string" ? image.replace(/^data:image\/jpeg;base64,/, "") : "";
  if (!data || data.length > MAX_FRAME_CHARS || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || !data.startsWith("/9j/")) return "That is not a picture the AI can use.";
  r.screen = { peer, data, at: now };
  return null;
}
/** The newest picture of the screen someone is sharing, if it is recent enough to still be what people see. */
export function latestScreen(meetingId: string, now = Date.now()): { who: string; data: string; at: number } | null {
  const r = rooms().get(meetingId);
  if (!r || !r.screen || now - r.screen.at > FRAME_FRESH_MS) return null;
  const p = r.peers.get(r.screen.peer);
  return p?.sharing ? { who: p.name, data: r.screen.data, at: r.screen.at } : null;
}

// ── What the AI does in the room ────────────────────────────────────────────
export function aiChat(meetingId: string, text: string): void {
  const r = room(meetingId);
  push(r, { kind: "chat", from: r.aiName, text: text.slice(0, 1800), ai: true });
}
/** The AI speaks: `clip` is its voice as audio when one could be made, otherwise browsers read `text` aloud with their own voice. */
/** `mute`: the line is for the chat only. Used when the persona has its own voice but this one line could not be made, so no other voice speaks in its place. */
export function aiSay(meetingId: string, text: string, audio?: { bytes: Buffer; mime: string }, now = Date.now(), mute = false): void {
  const r = room(meetingId);
  let clip: string | undefined;
  if (audio && audio.bytes.length > 0 && audio.bytes.length <= CLIP_MAX_BYTES) {
    clip = rid(9);
    r.clips.set(clip, { bytes: audio.bytes, mime: audio.mime, at: now });
    for (const [k, c] of r.clips) if (now - c.at > CLIP_MS || r.clips.size > CLIP_KEEP) r.clips.delete(k);
  }
  push(r, { kind: "ai-say", text: text.slice(0, 1800), clip, ...(mute ? { mute: true } : {}) }, now);
}
export const getClip = (meetingId: string, id: string): Clip | null => rooms().get(meetingId)?.clips.get(id) ?? null;
export function setSlide(meetingId: string, slide: SlideView | null): void {
  const r = room(meetingId);
  r.slide = slide;
  push(r, { kind: "slide", slide });
}

export function setDemo(meetingId: string, demo: DemoView | null): void {
  const r = room(meetingId);
  r.demo = demo;
  push(r, { kind: "demo", demo });
}

export function close(meetingId: string): void {
  const r = rooms().get(meetingId);
  if (!r || r.closed) return;
  r.closed = true;
  push(r, { kind: "ended" });
  setTimeout(() => { if (rooms().get(meetingId) === r) rooms().delete(meetingId); }, 60_000).unref?.();
}
export const peerCount = (meetingId: string, now = Date.now()): number => { const r = rooms().get(meetingId); if (!r || r.closed) return 0; reap(r, now); return r.peers.size; };
/** How long nobody has been in the room, in ms (0 while someone is there). Used to send the AI home from an empty room. */
export const emptyFor = (meetingId: string, now = Date.now()): number => { const r = rooms().get(meetingId); if (!r) return 0; reap(r, now); return r.peers.size > 0 ? 0 : now - r.lastHuman; };

/** A browser in the room says whether it is speaking the AI's lines. A demo or talk waits for the voice before it goes on, so sound and picture stay together. */
export function setSpeech(meetingId: string, busy: boolean, now = Date.now()): void { const r = rooms().get(meetingId); if (r && !r.closed) r.speech = { busy, at: now }; }
/** True while a browser reported speaking in the last 20 seconds (it repeats the report every 10, so a browser that vanished does not hold things up). */
export const speechBusy = (meetingId: string, now = Date.now()): boolean => { const r = rooms().get(meetingId); return Boolean(r && !r.closed && r.speech.busy && now - r.speech.at < 20_000); };
