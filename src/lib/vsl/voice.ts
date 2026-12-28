// VSL, Agent 2 (video producer): the presenter's voice and picture. The presenter is an AI Meeting persona, so the same face and voice are used in live
// meetings and in the video. Only a persona that is active (consent in place) with a usable voice is accepted. Server only.

import { getPersona } from "@/lib/ai-meeting/store";
import { readMedia } from "@/lib/ai-meeting/media";
import { cloneKey, isStudioVoice, speakLine, studioConfigured } from "@/lib/ai-meeting/voice-clone";
import { botName } from "@/lib/ai-meeting/types";

export interface Presenter { personaId: string; name: string; voiceId: string; photo: Buffer | null }
export type PresenterResult = { ok: true; presenter: Presenter } | { ok: false; error: string };

/** The ElevenLabs voice a persona speaks with in a video. A browser voice cannot be recorded, so it is refused. */
export function voiceIdOf(p: { voiceChoice?: { mode: string; id?: string }; voiceId?: string }, env: Record<string, string | undefined> = process.env): string | null {
  const c = p.voiceChoice;
  if (c?.mode === "browser") return null;
  if (c?.mode === "library" && c.id) return c.id;
  return p.voiceId || env.VSL_DEFAULT_VOICE_ID?.trim() || null;
}

export function loadPresenter(personaId: unknown): PresenterResult {
  const id = typeof personaId === "string" ? personaId.trim() : "";
  const p = id ? getPersona(id) : null;
  if (!p) return { ok: false, error: "Choose a presenter. Make one in AI Meeting first if you have none." };
  if (p.status !== "active") return { ok: false, error: `${p.name} is not active yet (it is ${p.status.replace("_", " ")}). Finish its set-up in AI Meeting.` };
  const voiceId = voiceIdOf(p);
  if (!voiceId) return { ok: false, error: `${p.name} has no voice a video can use. Clone a voice or choose a library voice in AI Meeting.` };
  // A Voice Studio voice ("vs-...") needs Voice Studio, anything else needs an ElevenLabs key.
  if (isStudioVoice(voiceId)) { if (!studioConfigured()) return { ok: false, error: "This presenter speaks with Voice Studio, but VOICESTUDIO_URL is not set on the server. Ask your admin." }; }
  else if (!cloneKey()) return { ok: false, error: "No ElevenLabs key is set, so the presenter cannot speak. Ask your admin." };
  const photo = readMedia(p.id, "photo")?.bytes ?? null;
  return { ok: true, presenter: { personaId: p.id, name: botName(p), voiceId, photo } };
}

/** A text cut into pieces the voice service accepts (each under `max` characters), at sentence ends where it can. */
export function splitForSpeech(text: string, max = 900): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?]+[.!?]*\s*/g) ?? [];
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ""; }
    if (s.length > max) { for (let i = 0; i < s.length; i += max) out.push(s.slice(i, i + max).trim()); continue; }
    cur += s;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

/** Says a text in the presenter's voice: one MP3 per piece, in order. Throws with a plain reason when the voice service refuses. */
export type Speak = (voiceId: string, text: string) => Promise<Buffer>;
export const speakWithEleven: Speak = async (voiceId, text) => {
  const r = await speakLine(voiceId, text);
  if (!r.ok) throw new Error(r.error);
  return Buffer.from(r.bytes);
};
