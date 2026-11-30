// POST /api/short-reels/projects/[id]/run { confirm? } - "Run AI Reel Agent". Without confirm it only answers with the cost estimate and the balance. With confirm it charges the estimate (the most a run can cost),
// starts the agent in the background and returns at once; progress is read from /events. If the run produces nothing the credits are given back.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { creditsFor, metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { notFound } from "@/lib/short-reels/http";
import { PipelineFailed, runPipeline } from "@/lib/short-reels/pipeline";
import { estimateCredits } from "@/lib/short-reels/shared";
import { getProject, getTranscript, patchProject } from "@/lib/short-reels/store";
import { sttReady } from "@/lib/short-reels/stt";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const r = await readJson(request);
  const confirm = !("blocked" in r) && r.body.confirm === true;
  const { id } = await ctx.params;
  const p = getProject(id);
  if (!p) return notFound();
  if (p.status === "running") return failure({ error: "The agent is already running on this video.", code: "conflict", status: 409 });
  const ws = currentWorkspace();
  const estimate = estimateCredits({ durationSec: p.durationSec, count: p.count, maxLoops: p.maxLoops });
  const price = creditsFor(ws, "short-reels");
  const needsTranscript = !getTranscript(id) && !(await sttReady());
  if (!confirm) return done({ ok: true, needsConfirm: true, estimate, credits: price.credits, needsTranscript });
  // Checked before anything is charged: a run that cannot start never costs credits.
  if (needsTranscript) return failure({ error: "Speech-to-text is not set up on this server (install Whisper: python -m pip install -U git+https://github.com/CluvexAI/whisper.git). Or paste or upload a transcript of the video (SRT or VTT) first, then run the agent.", code: "no_transcript", status: 409 });
  if (price.credits !== null && price.credits < estimate * price.price) return failure({ error: `Not enough Build Credits (${price.credits} left, ${estimate * price.price} needed). Ask your admin to top up, or choose fewer reels.`, code: "credits", status: 402 });
  patchProject(id, { status: "running", error: "", message: "Starting…", progress: 1, costEstimate: estimate });
  let started!: (v: true) => void;
  const go = new Promise<true>((res) => { started = res; });
  // The charge is taken before the work and refunded if the work throws (nothing came out). The route does not wait for the work.
  const job = metered(ws, "short-reels", async () => { started(true); return runPipeline(id); }, { units: estimate });
  const first = await Promise.race([go, job.then(() => false as const)]);
  if (first !== true) {
    const m = await job;
    patchProject(id, { status: "draft", progress: 0, message: "" });
    if (!m.ok) return failure({ error: m.error, code: m.code, status: m.status });
  }
  void job.then((m) => { if (!m.ok) patchProject(id, { status: "failed", error: m.error }); }).catch((e) => { if (!(e instanceof PipelineFailed)) patchProject(id, { status: "failed", error: "The run failed." }); });
  return done({ ok: true, started: true, estimate }, { status: 202 });
});
