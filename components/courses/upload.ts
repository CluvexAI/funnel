import { formatDuration } from "@/lib/courses/shared";
import { uploadToStorage } from "@/lib/uploads/client";

// Thin client for the existing /api/upload endpoint (images up to 10MB, videos up to 200MB, files up to 50MB).
export async function uploadFile(file: File, kind: "image" | "video" | "file"): Promise<string> {
  const r = await uploadToStorage(file, { kind });
  if (!r.ok) throw new Error(r.error);
  return r.url;
}

/**
 * Reads a video's length ("12:30") from its metadata in the browser — a local File or a direct video URL.
 * Resolves "" when it can't be read (unsupported codec, blocked URL, timeout): the caller just leaves Duration as is.
 */
export function probeVideoDuration(source: File | string, timeoutMs = 12_000): Promise<string> {
  return new Promise((resolve) => {
    const objectUrl = typeof source === "string" ? null : URL.createObjectURL(source);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    let done = false;
    const finish = (value: string) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      video.removeAttribute("src");
      video.load();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(""), timeoutMs);
    video.onloadedmetadata = () => finish(formatDuration(video.duration));
    video.onerror = () => finish("");
    video.src = objectUrl ?? (source as string);
  });
}
