// Export: the presets, PNG / JPG / WebP, a loop that fits the file under Google's size limit, and the Google Business photo checks. Server only (sharp).

import { readFile } from "node:fs/promises";
import path from "node:path";
import { ensureLocalUpload, uploadDir } from "@/lib/uploads/storage";
import { makeOutliner } from "@/lib/thumbnails/outline";
import { flyerToSvg } from "./render-svg";
import { ASPECTS, EXPORT_PRESETS, type ExportFormat, type ExportPreset, type FlyerSpec } from "./types";

/** Google Business photo rules, from one place. Guidance, not a guarantee: Google may change them. */
export const GOOGLE_PHOTO_RULES = { verified: "2026-12", formats: ["jpg", "png"] as ExportFormat[], minBytes: 10 * 1024, maxBytes: 5 * 1024 * 1024, minDim: 250, recommendedDim: 720 };

export interface GoogleCheck { ok: boolean; attachable: boolean; problems: string[] }
export function googleCheck(f: { format: ExportFormat; bytes: number; width: number; height: number }): GoogleCheck {
  const problems: string[] = [];
  if (!GOOGLE_PHOTO_RULES.formats.includes(f.format)) problems.push("Google Business accepts JPG or PNG, not " + f.format.toUpperCase() + ".");
  if (f.bytes < GOOGLE_PHOTO_RULES.minBytes) problems.push("The file is under 10 KB.");
  if (f.bytes > GOOGLE_PHOTO_RULES.maxBytes) problems.push("The file is over 5 MB.");
  if (Math.min(f.width, f.height) < GOOGLE_PHOTO_RULES.minDim) problems.push("The picture is smaller than 250×250.");
  const attachable = problems.length === 0;
  if (attachable && Math.min(f.width, f.height) < GOOGLE_PHOTO_RULES.recommendedDim) problems.push("720×720 or larger is recommended.");
  return { ok: problems.length === 0, attachable, problems };
}

export const presetById = (id: string): ExportPreset | undefined => EXPORT_PRESETS.find((p) => p.id === id);
export const CONTENT_TYPE: Record<ExportFormat, string> = { png: "image/png", jpg: "image/jpeg", webp: "image/webp" };

const uploadName = (src: string): string | null => /^\/api\/uploads\/([A-Za-z0-9][A-Za-z0-9._-]{0,120})$/.exec(src)?.[1] ?? null;

/** The pictures a spec uses, as data: URIs, scaled down so the SVG stays small. A picture that cannot be read is left out. */
export async function loadFlyerImages(spec: FlyerSpec): Promise<Record<string, string>> {
  const srcs = spec.layers.map((l) => (l.kind === "image" || l.kind === "logo" || l.kind === "background" ? l.src : "")).filter(Boolean);
  const sharp = (await import("sharp")).default;
  const out: Record<string, string> = {};
  for (const src of new Set(srcs)) {
    const name = uploadName(src);
    if (!name || !(await ensureLocalUpload(name))) continue;
    try {
      const bytes = await readFile(path.join(/*turbopackIgnore: true*/ uploadDir(), name));
      const img = sharp(bytes, { failOn: "none" }).rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true });
      const alpha = (await sharp(bytes, { failOn: "none" }).metadata()).hasAlpha;
      const buf = await (alpha ? img.png() : img.jpeg({ quality: 88 })).toBuffer();
      out[src] = `data:${alpha ? "image/png" : "image/jpeg"};base64,${buf.toString("base64")}`;
    } catch { /* leave this picture out */ }
  }
  return out;
}

export interface Rendered { bytes: Buffer; format: ExportFormat; width: number; height: number; contentType: string }

/** Renders a spec at an export size. The file is stepped down in quality until it fits under Google's 5 MB. */
export async function renderFlyer(spec: FlyerSpec, size: { w: number; h: number }, format: ExportFormat, maxBytes = GOOGLE_PHOTO_RULES.maxBytes): Promise<Rendered> {
  const sharp = (await import("sharp")).default;
  const svg = flyerToSvg(spec, { images: await loadFlyerImages(spec), outline: await makeOutliner({ font: spec.font }), idPrefix: "x" });
  const base = () => sharp(Buffer.from(svg), { density: 96 }).resize(size.w, size.h, { fit: "fill" }).flatten({ background: "#FFFFFF" });
  const done = (bytes: Buffer, f: ExportFormat): Rendered => ({ bytes, format: f, width: size.w, height: size.h, contentType: CONTENT_TYPE[f] });
  if (format === "png") {
    let bytes = await base().png({ compressionLevel: 9 }).toBuffer();
    if (bytes.length > maxBytes) bytes = await base().png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer();
    if (bytes.length <= maxBytes) return done(bytes, "png");
    // Still too big as a PNG: a JPG always fits.
    format = "jpg";
  }
  let quality = 92;
  for (;;) {
    const bytes = format === "webp" ? await base().webp({ quality }).toBuffer() : await base().jpeg({ quality, mozjpeg: true }).toBuffer();
    if (bytes.length <= maxBytes || quality <= 40) return done(bytes, format);
    quality -= 8;
  }
}

/** The size a spec is rendered at for a preset: the preset's own size when it has the same shape as the spec, else null (the flyer must be recomposed first). */
export const presetFits = (spec: FlyerSpec, preset: ExportPreset): boolean => spec.aspect === preset.aspect;
export const nativeSize = (spec: FlyerSpec): { w: number; h: number } => ASPECTS[spec.aspect];
