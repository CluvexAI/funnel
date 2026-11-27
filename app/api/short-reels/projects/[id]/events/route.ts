// GET /api/short-reels/projects/[id]/events - progress as server-sent events: the project's status, the six stages, the percentage and the message, about every 1.5 seconds, until the run is over.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { ownerRoute } from "@/lib/workspace-guard";
import { notFound, publicProject } from "@/lib/short-reels/http";
import { getProject } from "@/lib/short-reels/store";

export const GET = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const { id } = await ctx.params;
  if (!getProject(id)) return notFound();
  const enc = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;
  const stream = new ReadableStream({
    start(controller) {
      let last = "", ticks = 0;
      const send = () => {
        const p = getProject(id);
        if (!p) { controller.close(); if (timer) clearInterval(timer); return; }
        const body = JSON.stringify({ status: p.status, stages: p.stages, progress: p.progress, message: p.message, error: p.error, updatedAt: p.updatedAt });
        if (body !== last) { controller.enqueue(enc.encode(`event: stage\ndata: ${body}\n\n`)); last = body; }
        else if (++ticks % 10 === 0) controller.enqueue(enc.encode(": keep-alive\n\n"));
        if (p.status !== "running") { controller.enqueue(enc.encode(`event: end\ndata: ${JSON.stringify(publicProject(p).status)}\n\n`)); controller.close(); if (timer) clearInterval(timer); }
      };
      send();
      timer = setInterval(send, 1500);
      request.signal.addEventListener("abort", () => { if (timer) clearInterval(timer); try { controller.close(); } catch { /* already closed */ } });
    },
    cancel() { if (timer) clearInterval(timer); },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" } });
});
