// Server export: the same SVG the browser shows, with the photos embedded and the text turned into shapes, rendered by sharp to a 1280 x 720 JPG or PNG
// under YouTube's 2 MB limit, then saved as an upload of this workspace. Also makes AI backgrounds (gpt-image-1) and saves them the same way.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { kieConfigured, kieImage } from "@/lib/ai-images/kie";
import { openAiImage } from "@/lib/ai-images/openai";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { newStoredName } from "@/lib/uploads/rules";
import { ensureLocalUpload, saveUploadBytes, uploadDir } from "@/lib/uploads/storage";
import type { WorkspaceId } from "@/lib/workspace";
import { makeOutliner } from "./outline";
import { specToSvg } from "./render-svg";
import { ASPECTS, MAX_FILE_BYTES, dimsOf, type AspectKey, type ThumbnailSpec } from "./types";

export type ExportFormat = "jpg" | "png";

async function sharpLib() {
  return (await import("sharp")).default;
}

const uploadName = (src: string): string | null => /^\/api\/uploads\/([A-Za-z0-9][A-Za-z0-9._-]{0,120})$/.exec(src)?.[1] ?? null;

/** The pictures a spec uses, as data: URIs (scaled down, so the SVG stays small). A picture that can't be read is left out. */
export async function loadImages(spec: ThumbnailSpec): Promise<Record<string, string>> {
  const srcs = [spec.background.kind === "image" ? spec.background.src : "", spec.face?.src ?? "", spec.logo, ...(spec.images ?? []).map((l) => l.src)].filter(Boolean);
  const sharp = await sharpLib();
  const out: Record<string, string> = {};
  for (const src of new Set(srcs)) {
    const name = uploadName(src);
    if (!name || !(await ensureLocalUpload(name))) continue;
    try {
      const bytes = await readFile(path.join(/*turbopackIgnore: true*/ uploadDir(), name));
      const img = sharp(bytes, { failOn: "none" }).rotate().resize({ width: 1920, height: 1920, fit: "inside", withoutEnlargement: true });
      const alpha = (await sharp(bytes, { failOn: "none" }).metadata()).hasAlpha;
      const buf = await (alpha ? img.png() : img.jpeg({ quality: 85 })).toBuffer();
      out[src] = `data:${alpha ? "image/png" : "image/jpeg"};base64,${buf.toString("base64")}`;
    } catch { /* leave this picture out */ }
  }
  return out;
}

/** The rendered bytes of one variant. JPG quality steps down until the file fits under 2 MB. */
export async function renderBytes(spec: ThumbnailSpec, format: ExportFormat): Promise<{ bytes: Buffer; contentType: string; ext: string }> {
  const sharp = await sharpLib();
  const svg = specToSvg(spec, { images: await loadImages(spec), outline: await makeOutliner(spec), idPrefix: "x" });
  const { w, h } = dimsOf(spec);
  const base = () => sharp(Buffer.from(svg), { density: 96 }).resize(w, h, { fit: "fill" }).flatten({ background: "#000000" });
  if (format === "png") {
    let bytes = await base().png({ compressionLevel: 9 }).toBuffer();
    if (bytes.length > MAX_FILE_BYTES) bytes = await base().png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer();
    if (bytes.length <= MAX_FILE_BYTES) return { bytes, contentType: "image/png", ext: "png" };
    // Still too big as a PNG (a very detailed photo): a JPG always fits.
  }
  let quality = 92;
  for (;;) {
    const bytes = await base().jpeg({ quality, mozjpeg: true }).toBuffer();
    if (bytes.length <= MAX_FILE_BYTES || quality <= 40) return { bytes, contentType: "image/jpeg", ext: "jpg" };
    quality -= 8;
  }
}

/** Renders a variant and keeps it as an upload of this workspace. Returns its URL. */
export async function exportVariant(spec: ThumbnailSpec, format: ExportFormat, ws: WorkspaceId): Promise<{ url: string; bytes: number; ext: string }> {
  const r = await renderBytes(spec, format);
  const name = newStoredName(r.ext);
  await saveUploadBytes(name, r.bytes, r.contentType);
  recordUploadOwner(name, ws);
  return { url: `/api/uploads/${name}`, bytes: r.bytes.length, ext: r.ext };
}

/** A background picture from Kie AI (when KIE_API_KEY is set) or gpt-image-1, cropped to the thumbnail size and saved as an upload. Null on any failure: the caller uses designed art instead. */
export async function aiBackground(scene: string, ws: WorkspaceId, aspect: AspectKey = "16:9"): Promise<string | null> {
  const prompt = [
    `A YouTube thumbnail background: ${scene.slice(0, 400)}.`,
    "Bold, high contrast, simple composition, one clear subject, empty space on one side where a title will be placed, vivid colours, sharp focus.",
    "No text, no letters, no numbers, no logos, no watermarks, no recognisable real people.",
  ].join(" ");
  // The picture is asked for in the nearest shape the image service makes, then cropped to the exact size.
  let png: Buffer | null = null;
  if (kieConfigured()) {
    const made = await kieImage({ prompt, key: process.env.KIE_API_KEY ?? "", aspect: aspect === "16:9" ? "16:9" : aspect === "1:1" ? "1:1" : "9:16" });
    png = made?.bytes ?? null;
  }
  if (!png) png = await openAiImage({ prompt, size: aspect === "16:9" ? "1536x1024" : aspect === "1:1" ? "1024x1024" : "1024x1536" });
  if (!png) return null;
  try {
    const sharp = await sharpLib();
    const { w, h } = ASPECTS[aspect];
    const jpg = await sharp(png).resize(w, h, { fit: "cover", position: "centre" }).jpeg({ quality: 88 }).toBuffer();
    const name = newStoredName("jpg");
    await saveUploadBytes(name, jpg, "image/jpeg");
    recordUploadOwner(name, ws);
    return `/api/uploads/${name}`;
  } catch {
    return null;
  }
}
