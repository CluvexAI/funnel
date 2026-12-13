// POST /api/ai-meeting/personas/[id]/speak { text }: the persona says a line in its own cloned voice (MP3).
// Answers 409 when the persona has no cloned voice, so the Test room falls back to the browser's voice.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona } from "@/lib/ai-meeting/store";
import { consentLapsed } from "@/lib/ai-meeting/types";
import { cloneConfigured, speakLine } from "@/lib/ai-meeting/voice-clone";
import { elevenVoiceFor } from "@/lib/ai-meeting/lipsync";

type Ctx = { params: Promise<{ id: string }> };

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (!cloneConfigured() || p.status !== "active" || consentLapsed(p)) return failure({ error: "No ElevenLabs voice.", code: "no_voice", status: 409 });
  const voiceId = await elevenVoiceFor(p); // the cloned voice or a ready-made one; "" means the browser's voice
  if (!voiceId) return failure({ error: "No ElevenLabs voice.", code: "no_voice", status: 409 });
  const body = (await request.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text : "";
  const r = await speakLine(voiceId, text);
  if (!r.ok) return failure({ error: r.error, code: "tts_failed", status: 502 });
  return new Response(r.bytes, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
});
