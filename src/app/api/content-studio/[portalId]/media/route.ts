// Content Studio — media upload & validation (plan §13 POST /media, plan §8 Media
// Service). Stores into uploads/, parses image dimensions from the file header, and
// records per-platform spec validation on the asset.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, routeParams } from "@/lib/client-portals/api-helpers";
import path from "node:path";
import { mutateCsDb, listMedia, findMedia, uid } from "@/lib/content-studio/store";
import { pushAudit } from "@/lib/content-studio/audit";
import { readImageDims, validateMediaSpec } from "@/lib/content-studio/media";
import { guardCs } from "@/lib/content-studio/guard";
import { saveUploadBytes } from "@/lib/uploads/storage";
import { localFileOf, probeVideo } from "@/lib/content-studio/video-edit";
import type { MediaAsset, Platform } from "@/lib/content-studio/types";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
const PLATFORMS: Platform[] = ["facebook", "instagram", "gbp", "linkedin"];

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  return jsonOk({ media: listMedia(mutateCsDb((d) => d), portalId) });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "media.upload");
  if (!guard.ok) return guard.response;

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Expected multipart/form-data with a file field.", "bad_request", 400);
  const file = form.get("file");
  if (!(file instanceof File)) return jsonError("Missing file field.", "bad_request", 400);

  const isImage = file.type.startsWith("image/");
  const isVideo = file.type.startsWith("video/");
  if (!isImage && !isVideo) return jsonError("Only image or video files are supported.", "bad_request", 400);
  const max = isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (file.size > max) return jsonError(`File exceeds the ${Math.round(max / 1e6)}MB limit.`, "file_too_large", 413);

  const bytes = Buffer.from(await file.arrayBuffer());
  let width: number | null = null;
  let height: number | null = null;
  if (isImage) {
    const dims = readImageDims(bytes);
    if (dims) {
      width = dims.width;
      height = dims.height;
    }
  }
  const durationMsRaw = form.get("durationMs");
  let durationMs = typeof durationMsRaw === "string" && Number(durationMsRaw) > 0 ? Number(durationMsRaw) : null;

  // Store into uploads/ — served back via /api/uploads/[file] (same as app/api/upload).
  const safeExt = path.extname(file.name || "").toLowerCase().slice(0, 8) || (isImage ? ".png" : ".mp4");
  const name = `${uid("media")}${safeExt}`;
  await saveUploadBytes(name, bytes, file.type || (isImage ? "image/png" : "video/mp4"));
  if (isVideo) {
    // Read the real length and size from the file (best effort — ffmpeg may be missing before `npm install`).
    try {
      const p = await probeVideo(await localFileOf(`/api/uploads/${name}`));
      width = p.width;
      height = p.height;
      durationMs = Math.round(p.durationSec * 1000);
    } catch {
      /* keep what the browser reported */
    }
  }

  const spec = { type: isImage ? ("image" as const) : ("video" as const), bytes: file.size, width, height, durationMs };
  const specValidation: MediaAsset["specValidation"] = {};
  for (const platform of PLATFORMS) specValidation[platform] = validateMediaSpec(spec, platform);

  const altText = typeof form.get("altText") === "string" ? String(form.get("altText")).slice(0, 300) : "";
  const asset = mutateCsDb((db): MediaAsset => {
    const row: MediaAsset = {
      id: uid("med"),
      portalId,
      type: spec.type,
      storageUrl: `/api/uploads/${name}`,
      fileName: file.name || name,
      bytes: file.size,
      width,
      height,
      durationMs,
      specValidation,
      source: "upload",
      altText,
      createdAt: Date.now(),
    };
    db.media.push(row);
    pushAudit(db, {
      portalId,
      actor: "user:owner",
      actorType: "user",
      action: "media.uploaded",
      entity: row.id,
      after: { type: row.type, bytes: row.bytes, width, height },
    });
    return row;
  });

  return NextResponse.json({ ok: true, media: asset });
}
