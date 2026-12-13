// GET /api/ai-meeting/voices: the ready-made voices a persona can speak with (ElevenLabs), for the Voice step's picker.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { cloneConfigured, readyVoices } from "@/lib/ai-meeting/voice-clone";

export const GET = ownerRoute(async (_request: NextRequest) => {
  await connection();
  if (!cloneConfigured()) return done({ voices: [], configured: false }, { headers: { "Cache-Control": "no-store" } });
  const r = await readyVoices();
  if (!r.ok) return failure({ error: r.error, code: "voices_failed", status: 502 });
  return done({ voices: r.voices, configured: true }, { headers: { "Cache-Control": "no-store" } });
});
