// POST /api/ai-meeting/personas/[id]/lipsync { text } -> { jobId }: starts a lip-synced reply made from the persona's saved video and its voice.
// GET  /api/ai-meeting/personas/[id]/lipsync?job=<jobId> -> { status, step, url?, error? }: poll until status is done or failed.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona } from "@/lib/ai-meeting/store";
import { consentLapsed } from "@/lib/ai-meeting/types";
import { readMedia } from "@/lib/ai-meeting/media";
import { cloneConfigured } from "@/lib/ai-meeting/voice-clone";
import { MAX_LIPSYNC_VIDEO_BYTES, elevenVoiceFor, lipsyncConfigured, lipsyncJob, startLipsync } from "@/lib/ai-meeting/lipsync";

type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const bad = (error: string, status = 400) => failure({ error, code: "lipsync", status });

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (!lipsyncConfigured()) return bad("Lip-sync is not set up: KIE_API_KEY (or MUAPI_API_KEY) is missing on the server.", 503);
  if (p.status !== "active" || consentLapsed(p)) return bad("This persona is not active, or the person's consent has lapsed.");
  if (!cloneConfigured()) return bad("Lip-sync needs a voice service to make the voice: an ElevenLabs key in the Shared connector library, or Voice Studio (VOICESTUDIO_URL).");
  const voiceId = await elevenVoiceFor(p);
  if (!voiceId) return bad("Lip-sync needs the cloned voice or a ready-made voice. Choose one in the persona's Voice step: the browser voice makes no audio file.");
  const video = readMedia(id, "video");
  if (!video || !p.media?.video) return bad("Lip-sync needs the persona's saved video. Upload one in the Face step.");
  if (video.bytes.length > MAX_LIPSYNC_VIDEO_BYTES) return bad("The saved video is over 50 MB, which is MuAPI's limit. Upload a shorter or smaller video.");
  const body = (await request.json().catch(() => ({}))) as { text?: unknown };
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return bad("Nothing to say.");
  const r = startLipsync({ id, name: p.name }, voiceId, text, { bytes: video.bytes, mime: video.mime, at: p.media.video.at });
  return r.ok ? done({ jobId: r.jobId }, NO_STORE) : bad(r.error, r.status);
});

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  if (!getPersona(id)) return failure({ error: "Not found.", code: "not_found", status: 404 });
  const j = lipsyncJob(request.nextUrl.searchParams.get("job") ?? "", id);
  if (!j) return failure({ error: "That lip-sync job was not found.", code: "not_found", status: 404 });
  return done({ status: j.status, step: j.step, url: j.url, error: j.error }, NO_STORE);
});
