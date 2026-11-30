// POST /api/short-reels/media/[id]/transcript - "Create transcript": start writing out the words of a video in Media (in the background) -> { jobId }.
// GET ?job= - how it is going: { state: running|done|failed, fraction, error, srt, text, language, lines }. The transcript comes back as SRT.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { startTranscribe, transcribeStatus } from "@/lib/short-reels/transcribe-job";

type Ctx = { params: Promise<{ id: string }> };
const code = (s: number) => (s === 404 ? "not_found" : s === 409 ? "conflict" : "invalid");

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await ctx.params;
  const out = startTranscribe(id, undefined, Date.now(), r.body.best === true); // best: the most accurate model, slower
  return out.ok ? done({ ok: true, ...out.value }, { status: 202 }) : failure({ error: out.error, code: code(out.status), status: out.status });
});

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const out = transcribeStatus(request.nextUrl.searchParams.get("job") ?? "");
  return out.ok ? done({ ok: true, ...out.value }, { headers: { "Cache-Control": "no-store" } }) : failure({ error: out.error, code: "not_found", status: 404 });
});
