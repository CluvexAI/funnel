// GET /api/short-reels/projects - the recent projects, and what this server can do (is a speech-to-text service set up, the credit price).
// POST { mediaId, name?, goal, audience, lengthSec, count, platforms, goalMatchMin?, maxLoops? } - make a project from a video in Media. Nothing is charged until the agent is run.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { creditsFor } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { publicProject } from "@/lib/short-reels/http";
import { cleanProjectInput, estimateCredits, DEFAULTS, LIMITS } from "@/lib/short-reels/shared";
import { sttReady } from "@/lib/short-reels/stt";
import { createProject, getMedia, listProjects } from "@/lib/short-reels/store";

export const GET = ownerRoute(async () => {
  await connection();
  const c = creditsFor(currentWorkspace(), "short-reels");
  return done({ ok: true, projects: listProjects().map(publicProject), stt: await sttReady(), credits: c.credits, defaults: { goalMatchMin: DEFAULTS.goalMatchMin, maxLoops: DEFAULTS.maxLoops }, limits: { minVideoSeconds: LIMITS.minVideoSeconds } });
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const input = cleanProjectInput(r.body);
  if (!input.ok) return failure({ error: input.error, code: "invalid", status: 400 });
  const media = getMedia(typeof r.body.mediaId === "string" ? r.body.mediaId : "");
  if (!media) return failure({ error: "Choose a video from Media, or upload or download one first.", code: "invalid", status: 400 });
  if (media.status !== "ready") return failure({ error: media.status === "downloading" ? "That video is still downloading. Wait for it to finish." : "That video did not download. Remove it and try the link again.", code: "invalid", status: 400 });
  // Reels are cut from a long video: the library takes any video, but a project needs at least a minute.
  if (media.durationSec < LIMITS.minVideoSeconds) return failure({ error: `That video is ${Math.round(media.durationSec)} seconds long. Short Video Reels cuts long videos: choose one of at least a minute.`, code: "invalid", status: 400 });
  if (media.durationSec > LIMITS.maxVideoSeconds) return failure({ error: `That video is longer than ${LIMITS.maxVideoSeconds / 3600} hours.`, code: "invalid", status: 400 });
  const p = createProject({ ...input.value, mediaId: media.id, sourceFile: media.file, sourceName: media.name, durationSec: media.durationSec, width: media.width, height: media.height, hasAudio: media.hasAudio, costEstimate: estimateCredits({ durationSec: media.durationSec, count: input.value.count, maxLoops: input.value.maxLoops }) });
  return done({ ok: true, project: publicProject(p) }, { status: 201 });
});
