// Content Studio — background video render jobs. Rendering a reel takes seconds to minutes, so the API returns a job id
// at once and the screen polls it. Jobs live in memory (per server process); the finished video is a normal media asset.

import { saveUploadBytes } from "@/lib/uploads/storage";
import { pushAudit } from "./audit";
import { validateMediaSpec } from "./media";
import { mutateCsDb, uid } from "./store";
import type { MediaAsset, Platform } from "./types";
import { localFileOf, probeVideo, renderEdit, type EditSpec } from "./video-edit";

export interface VideoJob {
  id: string;
  portalId: string;
  state: "running" | "ready" | "failed";
  message: string;
  done: number;
  total: number;
  mediaId?: string;
  error?: string;
  createdAt: number;
}

const g = globalThis as unknown as { __csVideoJobs?: Map<string, VideoJob> };
const jobs = (): Map<string, VideoJob> => (g.__csVideoJobs ??= new Map());
const PLATFORMS: Platform[] = ["facebook", "instagram", "gbp", "linkedin"];

function sweep(now: number): void {
  for (const [k, v] of jobs()) if (now - v.createdAt > 6 * 3600_000) jobs().delete(k);
}

export function getVideoJob(id: string, portalId: string): VideoJob | null {
  const j = jobs().get(id);
  return j && j.portalId === portalId ? j : null;
}

export function runningVideoJob(portalId: string): VideoJob | null {
  for (const j of jobs().values()) if (j.portalId === portalId && j.state === "running") return j;
  return null;
}

export function startVideoJob(portalId: string, spec: Partial<EditSpec>): VideoJob {
  sweep(Date.now());
  const job: VideoJob = { id: uid("vjob"), portalId, state: "running", message: "Starting…", done: 0, total: Math.max(1, spec.clips?.length ?? 1), createdAt: Date.now() };
  jobs().set(job.id, job);
  return job;
}

/** Runs a started job to completion. Never throws: failures are recorded on the job. */
export async function runVideoJob(job: VideoJob, sourceStorageUrl: string, spec: Partial<EditSpec>, title: string): Promise<void> {
  try {
    job.message = "Reading the video…";
    const file = await localFileOf(sourceStorageUrl);
    const probe = await probeVideo(file);
    job.message = "Editing…";
    const out = await renderEdit(file, spec, probe, (d, t) => {
      job.done = d;
      job.total = t;
      job.message = `Editing clip ${d} of ${t}…`;
    });
    job.message = "Saving…";
    const name = `${uid("gen")}.mp4`;
    await saveUploadBytes(name, out.bytes, "video/mp4");
    const specValidation: MediaAsset["specValidation"] = {};
    for (const p of PLATFORMS) specValidation[p] = validateMediaSpec({ type: "video", bytes: out.bytes.length, width: out.width, height: out.height, durationMs: out.durationMs }, p);
    const asset = mutateCsDb((db): MediaAsset => {
      const row: MediaAsset = {
        id: uid("med"),
        portalId: job.portalId,
        type: "video",
        storageUrl: `/api/uploads/${name}`,
        fileName: `${title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "edit"}.mp4`,
        bytes: out.bytes.length,
        width: out.width,
        height: out.height,
        durationMs: out.durationMs,
        specValidation,
        source: "generated",
        altText: title.slice(0, 200),
        createdAt: Date.now(),
      };
      db.media.push(row);
      pushAudit(db, { portalId: job.portalId, actor: "user:owner", actorType: "user", action: "media.generated", entity: row.id, after: { type: "video", edited: true } });
      return row;
    });
    job.mediaId = asset.id;
    job.state = "ready";
    job.message = "Done.";
  } catch (e) {
    job.state = "failed";
    job.error = e instanceof Error ? e.message.slice(0, 300) : "Rendering failed.";
    job.message = job.error;
  }
}
