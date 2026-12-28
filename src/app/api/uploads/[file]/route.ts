import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import type { NextRequest } from "next/server";
import { signedUploadUrl, storageEnabled } from "@/lib/uploads/storage";

const CONTENT_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/x-m4v",
  ogv: "video/ogg",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain; charset=utf-8",
  srt: "application/x-subrip; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  zip: "application/zip",
};
/** Documents are served as downloads (PDF may open in the browser) and are never sniffed as HTML. */
const DOWNLOAD_EXTS = new Set(["doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "zip", "srt"]);

function notFound(): Response {
  return new Response("Not found", { status: 404 });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await params;
  // Files a buyer pays for ("dp-" names) are only ever served through /api/dp/download.
  if (file?.startsWith("dp-")) return notFound();
  if (!file || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(file) || file.includes("..")) {
    return notFound();
  }

  const filePath = path.join(process.cwd(), "uploads", file);
  let info;
  try {
    info = await stat(filePath);
  } catch {
    // Not on this server's disk: files live in the private storage bucket. Redirect to a short-lived signed URL
    // (the storage host handles Range requests, so video seeking keeps working).
    if (!storageEnabled()) return notFound();
    const signed = await signedUploadUrl(file, 3600).catch(() => null);
    if (!signed) return notFound();
    return new Response(null, {
      status: 302,
      headers: { Location: signed, "Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff" },
    });
  }
  if (!info.isFile()) return notFound();

  const contentType = CONTENT_TYPES[path.extname(file).slice(1).toLowerCase()] ?? "application/octet-stream";
  const baseHeaders: Record<string, string> = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
  };
  if (DOWNLOAD_EXTS.has(path.extname(file).slice(1).toLowerCase())) baseHeaders["Content-Disposition"] = "attachment";

  const range = request.headers.get("range");
  const match = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;

  if (match && (match[1] !== "" || match[2] !== "")) {
    let start: number;
    let end: number;
    if (match[1] === "") {
      const suffix = Number(match[2]);
      if (!Number.isFinite(suffix) || suffix <= 0) return rangeNotSupported(info.size);
      start = Math.max(0, info.size - suffix);
      end = info.size - 1;
    } else {
      start = Number(match[1]);
      end = match[2] === "" ? info.size - 1 : Number(match[2]);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return rangeNotSupported(info.size);
      if (end > info.size - 1) end = info.size - 1;
      if (start > end || start >= info.size) return rangeNotSupported(info.size);
    }

    const stream = Readable.toWeb(createReadStream(filePath, { start, end }));
    return new Response(stream as unknown as ReadableStream, {
      status: 206,
      headers: {
        ...baseHeaders,
        "Content-Range": `bytes ${start}-${end}/${info.size}`,
        "Content-Length": String(end - start + 1),
      },
    });
  }

  const stream = Readable.toWeb(createReadStream(filePath));
  return new Response(stream as unknown as ReadableStream, {
    status: 200,
    headers: {
      ...baseHeaders,
      "Content-Length": String(info.size),
    },
  });
}

function rangeNotSupported(size: number): Response {
  return new Response(null, {
    status: 416,
    headers: { "Content-Range": `bytes */${size}` },
  });
}
