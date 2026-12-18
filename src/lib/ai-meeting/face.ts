// AI Meeting animated face for Zoom, Meet and Teams. The meeting bot's camera is a web page we host (Recall "Output Media", see recall.ts). That page
// plays the AI's voice itself and moves the mouth to it, so the voice and the face always agree. This is the page's feed: for each meeting, the voice
// clips the AI has to say, in order, kept in memory. The page asks for what is new every second or so. If it stops asking (the bot left, or Recall could not
// open the page), `faceAlive` turns false and the caller goes back to sending the voice straight to the meeting.

import { randomBytes } from "node:crypto";

export interface FaceItem { seq: number; clip: string; ms: number }
interface Clip { bytes: Buffer; mime: string; at: number }
interface Face { seq: number; items: FaceItem[]; clips: Map<string, Clip>; lastPoll: number }

const CLIP_MAX_BYTES = 4 * 1024 * 1024;
const KEEP = 30;
const KEEP_MS = 30 * 60_000;
/** The page counts as present when it asked for news within this long. */
export const FACE_ALIVE_MS = 15_000;
const MP3_BYTES_PER_SECOND = 8000; // ElevenLabs mp3_44100_64

const g = globalThis as unknown as { __aiFaces?: Map<string, Face> };
const faces = (): Map<string, Face> => (g.__aiFaces ??= new Map());
const face = (id: string): Face => { let f = faces().get(id); if (!f) { f = { seq: 0, items: [], clips: new Map(), lastPoll: 0 }; faces().set(id, f); } return f; };

/** How long a voice clip lasts, in milliseconds (at least a second), worked out from its size. */
export const clipMs = (bytes: number): number => Math.max(1000, Math.round((bytes / MP3_BYTES_PER_SECOND) * 1000));

/** Queues one voice clip for the face page to play. Returns how long it lasts, or null when the clip is empty or too big. */
export function faceSay(meetingId: string, audio: { bytes: Buffer; mime: string }, now = Date.now()): number | null {
  if (audio.bytes.length === 0 || audio.bytes.length > CLIP_MAX_BYTES) return null;
  const f = face(meetingId);
  const clip = randomBytes(9).toString("base64url");
  const ms = clipMs(audio.bytes.length);
  f.clips.set(clip, { bytes: audio.bytes, mime: audio.mime, at: now });
  f.items.push({ seq: ++f.seq, clip, ms });
  for (const [k, c] of f.clips) if (now - c.at > KEEP_MS) f.clips.delete(k);
  while (f.clips.size > KEEP) f.clips.delete(f.clips.keys().next().value as string);
  if (f.items.length > KEEP) f.items.splice(0, f.items.length - KEEP);
  return ms;
}

/** What the page has not heard yet (items after number `since`). Asking counts as the page being present. */
export function faceFeed(meetingId: string, since: number, now = Date.now()): { seq: number; items: FaceItem[] } {
  const f = face(meetingId);
  f.lastPoll = now;
  return { seq: f.seq, items: f.items.filter((i) => i.seq > since) };
}

export const faceAlive = (meetingId: string, now = Date.now()): boolean => { const f = faces().get(meetingId); return Boolean(f && f.lastPoll > 0 && now - f.lastPoll < FACE_ALIVE_MS); };
export const faceClip = (meetingId: string, clip: string): Clip | null => faces().get(meetingId)?.clips.get(clip) ?? null;
export const faceClose = (meetingId: string): void => { faces().delete(meetingId); };
