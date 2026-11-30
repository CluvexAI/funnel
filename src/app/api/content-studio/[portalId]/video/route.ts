// Content Studio — video editing API.
//   GET  ?jobId=…                         → state of a render job
//   POST { action: "plan", mediaId, instruction, mode: "edit"|"reels", targetSeconds, count }
//        → the AI editor (Claude) watches preview frames and proposes edit plans (nothing is rendered yet)
//   POST { action: "render", mediaId, spec, title } → 202 { jobId }; the finished video becomes a media asset

import { NextResponse, after, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { guardCs } from "@/lib/content-studio/guard";
import { findMedia, mutateCsDb } from "@/lib/content-studio/store";
import { detectScenes, grabFrames, localFileOf, probeVideo, sanitizeSpec, type EditSpec } from "@/lib/content-studio/video-edit";
import { frameTimes, planEdits } from "@/lib/content-studio/video-ai";
import { getVideoJob, runningVideoJob, runVideoJob, startVideoJob } from "@/lib/content-studio/video-jobs";
import { RenderUnavailable } from "@/lib/content-studio/render";
import { getPortalsDb } from "@/lib/client-portals/store";

export async function GET(request: NextRequest, { params }: { params: Promise<{ portalId: string }> }): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "media.upload");
  if (!guard.ok) return guard.response;
  const jobId = new URL(request.url).searchParams.get("jobId") ?? "";
  const job = getVideoJob(jobId, portalId);
  if (!job) return jsonError("That edit is no longer tracked — check the media library.", "not_found", 404);
  return jsonOk({ job });
}

interface Body {
  action?: unknown;
  mediaId?: unknown;
  instruction?: unknown;
  mode?: unknown;
  targetSeconds?: unknown;
  count?: unknown;
  spec?: unknown;
  title?: unknown;
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ portalId: string }> }): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "media.upload");
  if (!guard.ok) return guard.response;
  const bodyRes = await readJsonBody<Body>(request);
  if (!bodyRes.ok) return bodyRes.response;
  const body = bodyRes.body;
  const action = typeof body.action === "string" ? body.action : "";
  const mediaId = typeof body.mediaId === "string" ? body.mediaId : "";
  const media = mutateCsDb((db) => findMedia(db, mediaId, portalId));
  if (!media || media.type !== "video") return jsonError("Pick an uploaded video first.", "not_found", 404);

  try {
    if (action === "plan") {
      const file = await localFileOf(media.storageUrl);
      const probe = await probeVideo(file);
      const scenes = await detectScenes(file, probe.durationSec);
      const frames = await grabFrames(file, frameTimes(probe.durationSec, scenes));
      const mode = body.mode === "reels" ? "reels" : "edit";
      const portal = getPortalsDb().portals.find((p) => p.id === portalId);
      const result = await planEdits({
        instruction: typeof body.instruction === "string" ? body.instruction.slice(0, 800) : "",
        mode,
        targetSeconds: Math.max(5, Math.min(Number(body.targetSeconds) || 30, 120)),
        count: Math.max(1, Math.min(Number(body.count) || 3, 5)),
        durationSec: probe.durationSec,
        scenes,
        frames,
        businessName: portal?.businessName,
        fileName: media.fileName,
      });
      return jsonOk({ ...result, durationSec: probe.durationSec, scenes: scenes.length, framesSeen: frames.length });
    }

    if (action === "render") {
      if (runningVideoJob(portalId)) return jsonError("Another video is still rendering — wait for it to finish.", "busy", 409);
      const probe = await probeVideo(await localFileOf(media.storageUrl));
      const spec = sanitizeSpec((body.spec ?? {}) as Partial<EditSpec>, probe.durationSec);
      const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 80) : "Edited video";
      const job = startVideoJob(portalId, spec);
      after(() => runVideoJob(job, media.storageUrl, spec, title));
      return NextResponse.json({ ok: true, jobId: job.id }, { status: 202 });
    }
    return jsonError("Unknown action.", "bad_request", 400);
  } catch (e) {
    if (e instanceof RenderUnavailable) return jsonError(e.message, "engine_missing", 503);
    return jsonError(e instanceof Error ? e.message : "Video request failed.", "video_failed", 422);
  }
}
