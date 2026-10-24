import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { NextRequest } from "next/server";

const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

const VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-m4v": "m4v",
  "video/ogg": "ogv",
};

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export async function POST(request: NextRequest): Promise<Response> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return fail(400, "Invalid upload payload.");
  }

  const raw = formData.get("file");
  if (!raw || typeof raw === "string" || typeof raw.arrayBuffer !== "function") {
    return fail(400, "No file provided.");
  }
  const file = raw as File;
  if (file.size === 0) return fail(400, "The file is empty.");

  const type = file.type;
  const isImage = Object.hasOwn(IMAGE_TYPES, type);
  const isVideo = Object.hasOwn(VIDEO_TYPES, type);
  if (!isImage && !isVideo) {
    return fail(415, "Unsupported file type. Use JPG, PNG, WebP, GIF, AVIF, MP4, WebM or MOV.");
  }

  const kind = formData.get("kind");
  if (typeof kind === "string" && kind && kind !== (isImage ? "image" : "video")) {
    return fail(
      400,
      isImage
        ? "That file is an image — switch to Image mode to upload it."
        : "That file is a video — switch to Video mode to upload it.",
    );
  }

  const max = isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (file.size > max) {
    return fail(
      413,
      `File too large — maximum ${isImage ? "10MB for images" : "200MB for videos"}.`,
    );
  }

  const ext = isImage ? IMAGE_TYPES[type] : VIDEO_TYPES[type];
  const name = `${Date.now()}-${randomUUID().replace(/-/g, "").slice(0, 12)}.${ext}`;
  const dir = path.join(process.cwd(), "uploads");

  try {
    await mkdir(dir, { recursive: true });
    await pipeline(
      Readable.fromWeb(
        file.stream() as unknown as import("node:stream/web").ReadableStream,
      ),
      createWriteStream(path.join(dir, name)),
    );
  } catch {
    return fail(500, "Could not save the file on this server.");
  }

  return Response.json(
    { url: `/api/uploads/${name}`, name, type, size: file.size, kind: isImage ? "image" : "video" },
    { status: 201 },
  );
}
