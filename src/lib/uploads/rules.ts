// Upload rules shared by the browser, /api/upload (legacy proxy path) and /api/upload/sign (direct path).
// Pure: no Node-only imports, so the client helper can import it too.

export const IMAGE_TYPES: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export const VIDEO_TYPES: Record<string, string> = {
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-m4v": "m4v",
  "video/ogg": "ogv",
};

// Downloadable course resources (kind=file). Matched by extension — browsers report inconsistent MIME types
// for documents. Active content (html, svg, js, exe…) is deliberately not allowed.
export const FILE_EXTS = new Set(["pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "zip"]);

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;

export type UploadKind = "image" | "video" | "file";

export type UploadCheck =
  | { ok: true; kind: UploadKind; ext: string; contentType: string; max: number }
  | { ok: false; status: number; error: string };

/** Same checks, in the same order, as the original /api/upload route. */
export function validateUpload(input: { name: string; type: string; size: number; kind?: string | null }): UploadCheck {
  const { name, type, size, kind } = input;
  if (!Number.isFinite(size) || size <= 0) return { ok: false, status: 400, error: "The file is empty." };

  if (kind === "file") {
    const ext = (name.split(".").pop() ?? "").toLowerCase();
    if (!FILE_EXTS.has(ext)) {
      return { ok: false, status: 415, error: "Unsupported file type. Use PDF, Word, Excel, PowerPoint, TXT, CSV or ZIP." };
    }
    if (size > MAX_FILE_BYTES) return { ok: false, status: 413, error: "File too large — maximum 50MB for files." };
    return { ok: true, kind: "file", ext, contentType: type || "application/octet-stream", max: MAX_FILE_BYTES };
  }

  const isImage = Object.hasOwn(IMAGE_TYPES, type);
  const isVideo = Object.hasOwn(VIDEO_TYPES, type);
  if (!isImage && !isVideo) {
    return { ok: false, status: 415, error: "Unsupported file type. Use JPG, PNG, WebP, GIF, AVIF, MP4, WebM or MOV." };
  }
  if (typeof kind === "string" && kind && kind !== (isImage ? "image" : "video")) {
    return {
      ok: false,
      status: 400,
      error: isImage
        ? "That file is an image — switch to Image mode to upload it."
        : "That file is a video — switch to Video mode to upload it.",
    };
  }
  const max = isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (size > max) {
    return { ok: false, status: 413, error: `File too large — maximum ${isImage ? "10MB for images" : "200MB for videos"}.` };
  }
  return { ok: true, kind: isImage ? "image" : "video", ext: isImage ? IMAGE_TYPES[type] : VIDEO_TYPES[type], contentType: type, max };
}

/** `<timestamp>-<12 hex>.<ext>` — the naming convention every uploaded file has always used. */
export function newStoredName(ext: string): string {
  return `${Date.now()}-${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12)}.${ext}`;
}
