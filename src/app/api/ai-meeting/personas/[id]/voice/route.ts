// POST /api/ai-meeting/personas/[id]/voice: turns the saved voice sample into a cloned voice (ElevenLabs). DELETE removes the clone.
// Allowed only when the persona's consent is active (yourself and original characters at once; another person once they agreed) and the sample is long enough.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona, setPersonaMedia, setPersonaVoiceChoice, setPersonaVoiceId } from "@/lib/ai-meeting/store";
import { consentLapsed } from "@/lib/ai-meeting/types";
import { MIN_VOICE_SECONDS, extFor, readMedia } from "@/lib/ai-meeting/media";
import { cloneConfigured, cloneVoice, deleteVoice, readyVoices } from "@/lib/ai-meeting/voice-clone";

type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const bad = (error: string, status = 400) => failure({ error, code: "invalid", status });

export const POST = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (!cloneConfigured()) return bad("Voice cloning is not set up: add an ElevenLabs key in the Shared connector library.");
  if (p.status !== "active" || consentLapsed(p)) return bad(p.kind === "authorized" ? "The person has not agreed yet. Their consent must be recorded before their voice is cloned." : "Save the persona first (not as a draft), then create the voice.");
  const sample = readMedia(id, "voice");
  if (!sample || (p.media?.voice?.seconds ?? 0) < MIN_VOICE_SECONDS) return bad(`Add a voice sample of at least ${MIN_VOICE_SECONDS} seconds first.`);
  if (p.voiceId) await deleteVoice(p.voiceId); // one clone per persona: replace, never pile up
  const r = await cloneVoice(p.name, sample.bytes, sample.mime, extFor(sample.mime));
  if (!r.ok) return bad(r.error, 502);
  const saved = setPersonaVoiceId(id, r.voiceId);
  return saved.ok ? done({ persona: saved.value }, NO_STORE) : bad(saved.error, saved.status ?? 400);
});

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (p.voiceId) await deleteVoice(p.voiceId);
  // Clearing the clone keeps the sample: setPersonaMedia would drop the id too, so write the same metadata back.
  const keep = p.media?.voice;
  const r = keep ? setPersonaMedia(id, "voice", { mime: keep.mime, size: keep.size, seconds: keep.seconds }) : { ok: true as const, value: p };
  return r.ok ? done({ persona: r.value }, NO_STORE) : bad(r.error, r.status ?? 400);
});

/** PUT { mode: "clone" | "library" | "browser", id?, name? }: which voice this persona speaks with. */
export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  if (!getPersona(id)) return failure({ error: "Not found.", code: "not_found", status: 404 });
  const body = (await request.json().catch(() => ({}))) as { mode?: unknown; id?: unknown; name?: unknown };
  if (body.mode === "library") {
    const list = await readyVoices();
    if (!list.ok) return bad(list.error, 502);
    const hit = list.voices.find((v) => v.id === body.id);
    if (!hit) return bad("That voice is not in the ready-made list.");
    body.name = hit.name;
  }
  const r = setPersonaVoiceChoice(id, body);
  return r.ok ? done({ persona: r.value }, NO_STORE) : bad(r.error, r.status ?? 400);
});
