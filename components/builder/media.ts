/**
 * Self-hosted media (plan §5.7 "image drop-in" / large-asset upload): files go
 * to the platform's /api/upload endpoint and are served from /api/uploads/<name>
 * with HTTP range support (seekable <video> playback).
 */

export const MAX_UPLOAD_BYTES: Record<"image" | "video", number> = {
  image: 10 * 1024 * 1024,
  video: 200 * 1024 * 1024,
};

export const VIDEO_ACCEPT = "video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg";
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/avif";

const VIDEO_FILE_RE = /\.(mp4|webm|ogv|ogg|mov|m4v)(\?|#|$)/i;
const IMAGE_FILE_RE = /\.(jpg|jpeg|png|webp|gif|avif)(\?|#|$)/i;

/** Uploaded platform media (/api/uploads/…) or inline data URLs. */
export function isSelfHostedUrl(url: string): boolean {
  return /^\/api\/uploads\//.test(url) || /^data:(video|image)\//.test(url);
}

/** True when the URL should render as a <video> element rather than an embed. */
export function isVideoFileUrl(url: string): boolean {
  return isSelfHostedUrl(url) || VIDEO_FILE_RE.test(url);
}

/** True when the URL should render as an <img> element rather than an embed. */
export function isImageFileUrl(url: string): boolean {
  return isSelfHostedUrl(url) || IMAGE_FILE_RE.test(url);
}

/** True for Instagram post/reel/TV URLs (rendered as official post embeds). */
export function isInstagramPostUrl(url: string): boolean {
  return /^https?:\/\/(www\.)?instagram\.com\/(p|reel|tv)\/[\w-]+/i.test(url.trim());
}

/**
 * Offline placeholder artwork (inline SVG data URL) so prebuilt sections look
 * complete before the user swaps in their own image.
 */
export function placeholderImage(label: string, width = 800, height = 520): string {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0" stop-color="#2c1639"/><stop offset="0.55" stop-color="#4a2160"/><stop offset="1" stop-color="#7c2e64"/>`,
    `</linearGradient></defs>`,
    `<rect width="${width}" height="${height}" fill="url(#g)"/>`,
    `<circle cx="${Math.round(width * 0.8)}" cy="${Math.round(height * 0.22)}" r="${Math.round(height * 0.11)}" fill="#ffffff" opacity="0.18"/>`,
    `<path d="M${Math.round(width * 0.08)} ${Math.round(height * 0.86)} L${Math.round(width * 0.32)} ${Math.round(height * 0.46)} L${Math.round(width * 0.5)} ${Math.round(height * 0.66)} L${Math.round(width * 0.66)} ${Math.round(height * 0.4)} L${Math.round(width * 0.92)} ${Math.round(height * 0.86)} Z" fill="#ffffff" opacity="0.2"/>`,
    `<text x="50%" y="88%" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="${Math.round(height * 0.08)}" font-weight="700" fill="#ffffff" opacity="0.8">${label}</text>`,
    `</svg>`,
  ].join("");
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export type UploadResult = { ok: true; url: string; name: string } | { ok: false; error: string };

/** Upload a local file to the self-hosted media store, reporting progress. */
export function uploadMedia(
  kind: "image" | "video",
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadResult> {
  return new Promise((resolve) => {
    const max = MAX_UPLOAD_BYTES[kind];
    if (file.size > max) {
      resolve({
        ok: false,
        error: `File too large — maximum ${kind === "image" ? "10MB for images" : "200MB for videos"}.`,
      });
      return;
    }

    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let body: { url?: string; name?: string; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText || "{}") as typeof body;
      } catch {
        body = {};
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.url) {
        resolve({ ok: true, url: body.url, name: body.name ?? file.name });
      } else {
        resolve({ ok: false, error: body.error || "Upload failed. Please try again." });
      }
    };
    xhr.onerror = () => resolve({ ok: false, error: "Upload failed — could not reach the server." });
    xhr.send(form);
  });
}
