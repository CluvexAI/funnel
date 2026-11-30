// Turns the builder's ad picture (an /api/uploads file or an inline data URI, PNG / JPEG / the designed SVG art) into
// the JPEG both ad platforms accept: 1200×628 (the 1.91:1 link-ad shape), base64. Server only.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { ensureLocalUpload, uploadDir } from "@/lib/uploads/storage";

const MAX_INPUT_BYTES = 8_000_000;

async function readInput(src: string): Promise<Buffer | null> {
  const upload = /^\/api\/uploads\/([A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(src);
  if (upload && !upload[1].includes("..")) {
    if (!(await ensureLocalUpload(src))) return null;
    const buf = await readFile(path.join(uploadDir(), upload[1])).catch(() => null);
    return buf && buf.length <= MAX_INPUT_BYTES ? buf : null;
  }
  const data = /^data:image\/(svg\+xml|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(src);
  if (data) {
    const buf = Buffer.from(data[2], "base64");
    return buf.length > 0 && buf.length <= MAX_INPUT_BYTES ? buf : null;
  }
  return null;
}

/** Base64 JPEG for the ad platforms, or null when the picture can't be used (the caller then makes a fresh one). */
export async function prepareAdImage(src: string | null | undefined): Promise<string | null> {
  if (!src) return null;
  try {
    const input = await readInput(src);
    if (!input) return null;
    const sharp = (await import("sharp")).default;
    const jpeg = await sharp(input, { density: 144 }).resize(1200, 628, { fit: "cover" }).jpeg({ quality: 84 }).toBuffer();
    return jpeg.toString("base64");
  } catch {
    return null;
  }
}
