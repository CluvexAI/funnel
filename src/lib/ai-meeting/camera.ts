// AI Meeting: the persona's photo as the bot's camera picture. Recall only takes a 16:9 JPEG, and persona photos are often a square
// PNG or a phone portrait, so they used to be dropped and the bot showed up with no face. This fits any photo into 1280x720: the whole
// photo sits in the middle over a soft blur of itself, so nobody is cropped or stretched.

import { cameraOk } from "./recall";

const W = 1280, H = 720;

/** A 16:9 JPEG made from any photo (jpeg, png, webp), or undefined when it cannot be read. Never throws. */
export async function cameraFrame(photo: Buffer | null | undefined): Promise<Buffer | undefined> {
  if (!photo || photo.length === 0) return undefined;
  try {
    const sharp = (await import("sharp")).default;
    const base = sharp(photo, { failOn: "none" }).rotate();
    const back = await base.clone().resize(W, H, { fit: "cover" }).blur(40).modulate({ brightness: 0.75 }).jpeg({ quality: 70 }).toBuffer();
    const front = await base.clone().resize(W, H, { fit: "inside", withoutEnlargement: false }).toBuffer();
    const out = await sharp(back).composite([{ input: front, gravity: "centre" }]).jpeg({ quality: 88 }).toBuffer();
    return cameraOk(out) ? out : undefined;
  } catch { return undefined; }
}
