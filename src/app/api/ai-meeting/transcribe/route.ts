// POST /api/ai-meeting/transcribe (raw audio body): turns a short spoken clip into text. Used by the Test room in browsers with no built-in
// speech recognition (Firefox). Clips are not stored.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { transcribeClip } from "@/lib/ai-meeting/voice-clone";

const MAX_BYTES = 4 * 1024 * 1024;
const OK_TYPES = /^(audio|video)\/(webm|ogg|mp4|mpeg|wav|x-wav)/i;

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const mime = (request.headers.get("content-type") ?? "").split(";")[0].trim();
  if (!OK_TYPES.test(mime)) return failure({ error: "Send the clip as audio.", code: "invalid", status: 415 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length < 1000) return done({ text: "" }, { headers: { "Cache-Control": "no-store" } });
  if (bytes.length > MAX_BYTES) return failure({ error: "That clip is too long.", code: "invalid", status: 413 });
  const r = await transcribeClip(bytes, mime);
  if (!r.ok) return failure({ error: r.error, code: "stt_failed", status: r.status });
  return done({ text: r.text }, { headers: { "Cache-Control": "no-store" } });
});
