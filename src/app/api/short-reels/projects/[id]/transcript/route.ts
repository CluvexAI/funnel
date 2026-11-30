// GET /api/short-reels/projects/[id]/transcript - the transcript lines (with the start of each) and its quality. POST { text } - give a transcript yourself (SRT, VTT or lines that start with a time):
// the same as if the speech-to-text service had made it, but the word times are estimated and the studio says so.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { notFound } from "@/lib/short-reels/http";
import { importTranscript } from "@/lib/short-reels/pipeline";
import { LIMITS } from "@/lib/short-reels/shared";
import { getProject, getTranscript, patchProject } from "@/lib/short-reels/store";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { id } = await ctx.params;
  if (!getProject(id)) return notFound();
  const t = getTranscript(id);
  return done({ ok: true, transcript: t ? { provider: t.provider, estimated: t.estimated, language: t.language, duration: t.duration, quality: t.quality, segments: t.segments.slice(0, 4000) } : null });
});

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await ctx.params;
  const p = getProject(id);
  if (!p) return notFound();
  if (p.status === "running") return failure({ error: "The agent is running. Wait for it to finish.", code: "conflict", status: 409 });
  const text = typeof r.body.text === "string" ? r.body.text.slice(0, LIMITS.transcriptChars) : "";
  if (text.trim().length < 20) return failure({ error: "Paste the transcript text, or upload an SRT or VTT file.", code: "invalid", status: 400 });
  const out = importTranscript(id, text);
  if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
  patchProject(id, { status: "draft", error: "" });
  return done({ ok: true, words: out.transcript.words.length, quality: out.transcript.quality });
});
