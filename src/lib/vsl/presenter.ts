// The ready-made presenter for the Video Sales Letter: an original character (so no consent is needed) with a calm, clear ready-made voice picked for explaining
// an audit to a business owner. One click makes it; it then shows up as a normal AI Meeting persona that can also be edited or given a face photo there.
// It never copies a real person: the voice is one of ElevenLabs' own ready-made voices.

import { createPersona, listPersonas, setPersonaVoiceChoice } from "@/lib/ai-meeting/store";
import { cloneKey, readyVoices, studioConfigured, studioVoices, type ReadyVoice } from "@/lib/ai-meeting/voice-clone";
import type { Persona } from "@/lib/ai-meeting/types";
import { voiceIdOf } from "./voice";

export const PRESENTER_ROLE = "Video sales letter presenter";
export const PRESENTER_NAME = "Mira";

export const PRESENTER_SPEC = {
  kind: "fictional",
  name: PRESENTER_NAME,
  role: PRESENTER_ROLE,
  language: "English",
  style: "A calm, friendly digital-growth advisor. Speaks slowly and clearly in short sentences and plain words, never jargon. Talks to the business owner as \"you\". Explains one problem at a time, says why it matters to their business, then how it is fixed. Honest and never pushy.",
  knowledge: "",
  topics: "The online audit of one business: what it found, why it matters and how the reseller's own services fix it.",
  neverCommit: ["prices", "guarantees", "results", "timelines"],
  // Steady and clear: fairly formal, slower than the default, no jokes.
  tone: { formality: 60, pace: 35, humour: 5 },
} as const;

const GOOD = /calm|clear|warm|friendly|professional|pleasant|soothing|confident|narrat|conversational|articulate|reassuring/;
const BAD = /child|young|kid|teen|raspy|gruff|deep|intense|aggressive|whisper|robot|sassy|excited|energetic|villain|scary|elderly|old/;

/** Higher is better: a calm, clear female advisor voice that sounds natural for narration, with a small lean towards accents an Indian owner finds easy. */
export function scoreVoice(v: Pick<ReadyVoice, "name" | "description">): number {
  const t = `${v.name} ${v.description}`.toLowerCase();
  let s = 0;
  if (/\bfemale\b|\bwoman\b/.test(t)) s += 3;
  if (/\bmale\b/.test(t) && !/\bfemale\b/.test(t)) s -= 1;
  for (const w of t.match(new RegExp(GOOD.source, "g")) ?? []) { void w; s += 2; }
  if (BAD.test(t)) s -= 4;
  if (/indian|british|neutral|standard/.test(t)) s += 1;
  if (/middle[- ]aged|adult/.test(t)) s += 1;
  return s;
}

/** The best of the ready-made voices, or null when there are none. The same list always gives the same voice. */
export function pickVoice(voices: readonly ReadyVoice[]): ReadyVoice | null {
  if (!voices.length) return null;
  return voices.slice().sort((a, b) => scoreVoice(b) - scoreVoice(a) || a.name.localeCompare(b.name))[0];
}

const usable = (p: Persona): boolean => p.status === "active" && !!voiceIdOf(p);

export type Made = { ok: true; persona: Persona; created: boolean; voice: string } | { ok: false; error: string };
export interface PresenterDeps {
  /** ElevenLabs' ready-made voices. */
  voices: () => Promise<{ ok: true; voices: ReadyVoice[] } | { ok: false; error: string }>;
  /** Is an ElevenLabs key set? */
  configured: () => boolean;
  /** Is Voice Studio (the open-source voice server on your own computer) set up? It is used first when it is. */
  studio?: () => boolean;
  /** Voice Studio's voices. */
  studioVoices?: () => Promise<{ ok: true; voices: { id: string; name: string; cloned: boolean }[] } | { ok: false; error: string }>;
}
const realDeps: PresenterDeps = { voices: () => readyVoices(), configured: () => cloneKey().length > 0, studio: () => studioConfigured(), studioVoices: () => studioVoices() };

/** Voice Studio's own default voice. A saved voice profile is somebody's cloned voice and needs that person's consent, so it is never picked for the presenter. */
export const STUDIO_DEFAULT_VOICE = "vs-default";

/** The VSL presenter: the one that already exists and can speak, or a new one with the best ready-made voice. Safe to call twice. */
export async function ensurePresenter(by = "vsl", deps: PresenterDeps = realDeps): Promise<Made> {
  const have = listPersonas().find((p) => p.role === PRESENTER_ROLE && usable(p));
  if (have) return { ok: true, persona: have, created: false, voice: have.voiceChoice?.mode === "library" ? have.voiceChoice.name ?? "" : "" };
  let voice: { id: string; name: string } | null = null;
  if (deps.studio?.() && deps.studioVoices) {
    // Voice Studio first: it runs on your own computer, so there is no per-word cost.
    const sv = await deps.studioVoices();
    if (!sv.ok) return { ok: false, error: sv.error };
    if (!sv.voices.some((v) => v.id === STUDIO_DEFAULT_VOICE)) return { ok: false, error: "Voice Studio did not list its default voice. Open Voice Studio and check that a speech engine is installed." };
    voice = { id: STUDIO_DEFAULT_VOICE, name: "Voice Studio" };
  } else {
    if (!deps.configured()) return { ok: false, error: "No voice service is set up. Set VOICESTUDIO_URL (Voice Studio) or add an ElevenLabs key in API Keys." };
    const list = await deps.voices();
    if (!list.ok) return { ok: false, error: list.error };
    const best = pickVoice(list.voices);
    if (!best) return { ok: false, error: "ElevenLabs has no ready-made voices on this account to use." };
    voice = { id: best.id, name: best.name };
  }
  // A half-made one from an earlier try (made, but the voice step failed) is finished instead of making another.
  const half = listPersonas().find((p) => p.role === PRESENTER_ROLE);
  let persona = half;
  if (!persona) {
    const made = createPersona({ ...PRESENTER_SPEC, neverCommit: [...PRESENTER_SPEC.neverCommit], tone: { ...PRESENTER_SPEC.tone } }, by);
    if (!made.ok) return { ok: false, error: made.error };
    persona = made.value;
  }
  const set = setPersonaVoiceChoice(persona.id, { mode: "library", id: voice.id, name: voice.name });
  if (!set.ok) return { ok: false, error: set.error };
  return { ok: true, persona: set.value, created: !half, voice: voice.name };
}
