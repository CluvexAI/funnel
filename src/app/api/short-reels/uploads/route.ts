// The chunked upload of the long video, or a download from a direct link to the file: POST { action: "link", url } -> { uploadId }, then GET ?id= for { state: downloading|ready|failed, received, total, error }.
// POST { action: "start", name, size } -> { uploadId, chunkBytes }. PUT ?id=&index= with the bytes of the next chunk (in order). POST { action: "cancel", id } gives up.
// POST { action: "captions", url } -> { captions: { srt, track, tracks, lines } }: a YouTube video's own captions as the transcript, nothing else downloaded.
// POST { action: "finish", id } after the last chunk: the file is checked and goes into the Media library -> { mediaId }.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { checkLink } from "@/lib/short-reels/link";
import { CaptionsError, fetchCaptions } from "@/lib/short-reels/captions";
import { inspectYoutube, NOT_ENABLED, YoutubeError, youtubeEnabled } from "@/lib/short-reels/youtube";
import { addChunk, cancelUpload, CHUNK_MAX_BYTES, finishUpload, startLinkDownload, startUpload, uploadStatus } from "@/lib/short-reels/upload";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (r.body.action === "link") {
    const out = await startLinkDownload(r.body.url, Date.now(), undefined, { confirmRights: r.body.confirmRights === true, height: typeof r.body.height === "number" ? r.body.height : undefined });
    return out.ok ? done({ ok: true, ...out.value }) : failure({ error: out.error, code: out.status === 409 ? "conflict" : "invalid", status: out.status });
  }
  if (r.body.action === "inspect") {
    // What a YouTube link holds (title, picture, length, qualities with sizes): nothing is downloaded.
    const c = checkLink(typeof r.body.url === "string" ? r.body.url : "");
    if (!c.ok) return failure({ error: c.error, code: "invalid", status: 400 });
    if (!c.youtube) return failure({ error: "A preview is only available for YouTube links.", code: "invalid", status: 400 });
    if (!youtubeEnabled()) return failure({ error: NOT_ENABLED, code: "invalid", status: 400 });
    try { return done({ ok: true, preview: await inspectYoutube(c.url.toString()) }); }
    catch (e) { return failure({ error: e instanceof YoutubeError ? e.message : "That video could not be read.", code: "invalid", status: 400 }); }
  }
  if (r.body.action === "captions") {
    // The video's own captions as the transcript (SRT), without downloading the video: for when YouTube will not hand the video over, or to skip transcribing it.
    const c = checkLink(typeof r.body.url === "string" ? r.body.url : "");
    if (!c.ok) return failure({ error: c.error, code: "invalid", status: 400 });
    if (!c.youtube) return failure({ error: "Captions can only be taken from a YouTube link.", code: "invalid", status: 400 });
    try { return done({ ok: true, captions: await fetchCaptions(c.url.toString()) }); }
    catch (e) { return failure({ error: e instanceof CaptionsError ? e.message : "The captions could not be read.", code: "invalid", status: 400 }); }
  }
  if (r.body.action === "finish") {
    const out = await finishUpload(typeof r.body.id === "string" ? r.body.id : "");
    return out.ok ? done({ ok: true, mediaId: out.value.id }) : failure({ error: out.error, code: out.status === 404 ? "not_found" : out.status === 409 ? "conflict" : "invalid", status: out.status });
  }
  if (r.body.action === "cancel") { await cancelUpload(typeof r.body.id === "string" ? r.body.id : ""); return done({ ok: true }); }
  const out = await startUpload({ name: r.body.name, size: r.body.size });
  return out.ok ? done({ ok: true, ...out.value }) : failure({ error: out.error, code: out.status === 409 ? "conflict" : out.status === 413 ? "too_large" : "invalid", status: out.status });
});

export const PUT = ownerRoute(async (request: NextRequest) => {
  await connection();
  const id = request.nextUrl.searchParams.get("id") ?? "";
  const index = Number(request.nextUrl.searchParams.get("index"));
  if (!id || !Number.isInteger(index) || index < 0) return failure({ error: "Missing chunk number.", code: "invalid", status: 400 });
  if (Number(request.headers.get("content-length") ?? 0) > CHUNK_MAX_BYTES) return failure({ error: "That chunk is too large.", code: "too_large", status: 413 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  const out = await addChunk(id, index, bytes);
  return out.ok ? done({ ok: true, ...out.value }) : failure({ error: out.error, code: out.status === 404 ? "not_found" : out.status === 409 ? "conflict" : out.status === 413 ? "too_large" : "invalid", status: out.status });
});

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const out = uploadStatus(request.nextUrl.searchParams.get("id") ?? "");
  return out.ok ? done({ ok: true, ...out.value }) : failure({ error: out.error, code: "not_found", status: 404 });
});
