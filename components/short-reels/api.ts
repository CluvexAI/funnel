// Short Video Reels: the browser side of /api/short-reels. Every call answers { ok: true, ... } or { ok: false, error }.
import type { Project, Quality, ReelCopy, Scores, StageState, Stage, ReelStatus, Tam, VerifyIssue } from "@/lib/short-reels/shared";

export interface MediaItemPublic { id: string; name: string; url: string; sizeBytes: number; durationSec: number; width: number; height: number; hasAudio: boolean; source: "upload" | "link" | "youtube"; link: string; status: "downloading" | "ready" | "failed"; error: string; createdAt: number; usedBy: { id: string; name: string }[]; progress: { received: number; total: number; phase: string } | null }
export interface YoutubePreviewPublic { id: string; url: string; title: string; channel: string; durationSec: number; thumbnail: string; options: { height: number; sizeBytes: number }[] }
export interface CaptionsPublic { videoId: string; track: { code: string; name: string; generated: boolean; translated: boolean }; tracks: { code: string; name: string; generated: boolean }[]; srt: string; lines: number; durationSec: number }
export interface MediaStats { count: number; usedBytes: number; quotaBytes: number; freeBytes: number; diskBytes: number }
export type PublicProject = Omit<Project, "sourceFile"> & { sourceUrl: string | null };
export interface PublicReel {
  id: string; projectId: string; candidateId: string; index: number; title: string; start: number; end: number; length: number; status: ReelStatus; loopCount: number; goalMatch: number; needsHumanReview: boolean;
  topText: string; copy: ReelCopy; issues: string[]; error: string; postId: string | null; videoUrl: string | null; thumbUrl: string | null; thumbWideUrl: string | null;
  createdAt?: number; updatedAt?: number;
  scores: Scores | null; virality: number | null; tam: Tam | null; momentEngine: "model" | "rules" | null;
  loops: { loopNo: number; passed: boolean; goalMatch: number; issues: VerifyIssue[]; fixes: string[]; engine: "model" | "rules" }[];
}
export interface Counts { total: number; review: number; approved: number; scheduled: number; failed: number }
export interface TranscriptInfo { provider: "stt" | "import"; estimated: boolean; words: number; quality: Quality }
export interface Progress { status: PublicProject["status"]; stages: Record<Stage, StageState>; progress: number; message: string; error: string; updatedAt: number }

type R<T> = { ok: true; data: T } | { ok: false; error: string; code?: string };

async function call<T>(url: string, init?: RequestInit): Promise<R<T>> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: init?.body && !(init.body instanceof Blob) ? { "Content-Type": "application/json" } : undefined });
    const j = (await res.json().catch(() => null)) as ({ ok?: boolean; error?: string; code?: string } & T) | null;
    if (!res.ok || !j || j.ok === false) return { ok: false, error: j?.error ?? "Something went wrong. Try again.", code: j?.code };
    return { ok: true, data: j as T };
  } catch { return { ok: false, error: "Could not reach the server. Check your connection and try again." }; }
}
const json = (method: string, body?: unknown): RequestInit => ({ method, body: body === undefined ? undefined : JSON.stringify(body) });
const base = "/api/short-reels";

export const api = {
  projects: () => call<{ projects: PublicProject[]; stt: boolean; credits: number | null; defaults: { goalMatchMin: number; maxLoops: number } }>(`${base}/projects`),
  linkVideo: (url: string, confirmRights = false, height?: number) => call<{ uploadId: string }>(`${base}/uploads`, json("POST", { action: "link", url, confirmRights, height })),
  captions: (url: string) => call<{ captions: CaptionsPublic }>(`${base}/uploads`, json("POST", { action: "captions", url })),
  inspectLink: (url: string) => call<{ preview: YoutubePreviewPublic }>(`${base}/uploads`, json("POST", { action: "inspect", url })),
  uploadStatus: (id: string) => call<{ state: "uploading" | "downloading" | "failed" | "ready"; received: number; total: number; error: string; name: string; phase: string; mediaId: string }>(`${base}/uploads?id=${encodeURIComponent(id)}`),
  finishUpload: (id: string) => call<{ mediaId: string }>(`${base}/uploads`, json("POST", { action: "finish", id })),
  media: () => call<{ items: MediaItemPublic[]; stats: MediaStats }>(`${base}/media`),
  deleteMedia: (id: string) => call<object>(`${base}/media/${id}`, json("DELETE")),
  cancelUpload: (id: string) => call<object>(`${base}/uploads`, json("POST", { action: "cancel", id })),
  createProject: (v: object) => call<{ project: PublicProject }>(`${base}/projects`, json("POST", v)),
  project: (id: string) => call<{ project: PublicProject; counts: Counts; transcript: TranscriptInfo | null }>(`${base}/projects/${id}`),
  deleteProject: (id: string) => call<object>(`${base}/projects/${id}`, json("DELETE")),
  estimate: (id: string) => call<{ needsConfirm: boolean; estimate: number; credits: number | null; needsTranscript: boolean }>(`${base}/projects/${id}/run`, json("POST", {})),
  run: (id: string) => call<{ started: boolean; estimate: number }>(`${base}/projects/${id}/run`, json("POST", { confirm: true })),
  reels: (id: string) => call<{ reels: PublicReel[]; counts: Counts }>(`${base}/projects/${id}/reels`),
  transcript: (id: string) => call<{ transcript: { provider: string; estimated: boolean; language: string; duration: number; quality: Quality; segments: { start: number; end: number; text: string }[] } | null }>(`${base}/projects/${id}/transcript`),
  createTranscript: (mediaId: string, best = false) => call<{ jobId: string }>(`${base}/media/${mediaId}/transcript`, json("POST", { best })),
  transcriptJob: (mediaId: string, job: string) => call<{ state: "running" | "done" | "failed"; fraction: number; error: string; srt: string; text: string; language: string; lines: number }>(`${base}/media/${mediaId}/transcript?job=${encodeURIComponent(job)}`),
  importTranscript: (id: string, text: string) => call<{ words: number; quality: Quality }>(`${base}/projects/${id}/transcript`, json("POST", { text })),
  approveAll: (id: string) => call<{ approved: number }>(`${base}/projects/${id}/approve-all`, json("POST")),
  regenerate: (reelId: string) => call<{ reels: PublicReel[] }>(`${base}/reels/${reelId}/regenerate`, json("POST")),
  approve: (reelId: string) => call<object>(`${base}/reels/${reelId}/approve`, json("POST")),
  download: (reelId: string) => call<{ url: string; fileName: string; thumbUrl: string | null; thumbWideUrl: string | null }>(`${base}/reels/${reelId}/download`),
  regenerateThumb: (reelId: string) => call<{ reels: PublicReel[] }>(`${base}/reels/${reelId}/thumbnail/regenerate`, json("POST")),
  schedule: (reelId: string, v: object) => call<{ result: { postId: string | null; scheduledAt: number; skipped: string[] } }>(`${base}/reels/${reelId}/schedule`, json("POST", v)),
  brands: () => call<{ brands: { id: string; name: string; timezone: string }[] }>("/api/social/brands"),
  accounts: (brandId: string) => call<{ accounts: { id: string; platform: string; name: string; handle?: string; status: string; mode: string }[] }>(`/api/social/${encodeURIComponent(brandId)}/accounts`),
  platforms: (brandId: string) => call<{ platforms: any[] }>(`/api/social/platforms?brand=${encodeURIComponent(brandId)}`),
  confirmGrant: (brandId: string, grantId: string, picks: { kind: string; id: string }[]) => call<{ accounts: any[] }>(`/api/social/${encodeURIComponent(brandId)}/grants/${encodeURIComponent(grantId)}`, json("POST", { picks })),
  connectTest: (brandId: string, platform: string, name: string) => call<{ account: any }>(`/api/social/${encodeURIComponent(brandId)}/accounts`, json("POST", { platform, name })),
  disconnect: (brandId: string, id: string) => call<object>(`/api/social/${encodeURIComponent(brandId)}/accounts/${encodeURIComponent(id)}`, json("DELETE")),
};

/** Sends the video in 50 MB chunks, in order, so a file of any size gets through the request limit. Returns the id to create the project with. */
export async function uploadVideo(file: File, onProgress: (fraction: number) => void, signal?: AbortSignal): Promise<{ ok: true; mediaId: string } | { ok: false; error: string }> {
  const start = await call<{ uploadId: string; chunkBytes: number }>(`${base}/uploads`, json("POST", { action: "start", name: file.name, size: file.size }));
  if (!start.ok) return start;
  const { uploadId, chunkBytes } = start.data;
  const total = Math.ceil(file.size / chunkBytes);
  for (let i = 0; i < total; i++) {
    if (signal?.aborted) { void call(`${base}/uploads`, json("POST", { action: "cancel", id: uploadId })); return { ok: false, error: "Upload cancelled." }; }
    let sent = false, last = "";
    for (let attempt = 0; attempt < 3 && !sent; attempt++) {
      const r = await call<{ received: number }>(`${base}/uploads?id=${encodeURIComponent(uploadId)}&index=${i}`, { method: "PUT", body: file.slice(i * chunkBytes, Math.min(file.size, (i + 1) * chunkBytes)), signal });
      if (r.ok) sent = true; else { last = r.error; if (r.code === "conflict" || r.code === "invalid") break; }
    }
    if (!sent) return { ok: false, error: last || "The upload failed." };
    onProgress((i + 1) / total);
  }
  // The last chunk is in: the server checks the file and puts it in Media.
  const fin = await api.finishUpload(uploadId);
  return fin.ok ? { ok: true, mediaId: fin.data.mediaId } : { ok: false, error: fin.error };
}
