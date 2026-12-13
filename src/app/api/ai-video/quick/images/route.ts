// POST (multipart, field "file"): adds one picture for Image to video. It is checked here (a real PNG, JPG or WebP, at most 10 MB), copied to Kie AI, and
// answered as {image: {ref, name}}. The reference is what a later request uses. Free: nothing is charged for adding a picture.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { kieConfigured, kieUpload, lastKieError } from "@/lib/ai-images/kie";
import { addImage, MAX_IMAGE_BYTES, sniffImage } from "@/lib/ai-video/quick/images";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  if (!kieConfigured()) return failure({ error: "AI video making is not set up yet. Ask your admin.", code: "config", status: 503 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") return failure({ error: "Choose a picture to add.", code: "invalid", status: 400 });
  if (file.size > MAX_IMAGE_BYTES) return failure({ error: "That picture is over 10 MB. Use a smaller one.", code: "invalid", status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) return failure({ error: "Use a PNG, JPG or WebP picture.", code: "invalid", status: 400 });
  const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
  const url = await kieUpload(bytes, type, `i2v-${Date.now().toString(36)}.${ext}`, process.env.KIE_API_KEY ?? "");
  if (!url) return failure({ error: lastKieError() || "The picture could not be added. Try again.", code: "kie", status: 502 });
  const img = addImage(url, typeof file.name === "string" ? file.name.replace(/[^\w.\- ]+/g, "").trim() || `picture.${ext}` : `picture.${ext}`, bytes.length);
  return done({ image: { ref: img.ref, name: img.name } }, { status: 201 });
}, ["admin", "reseller"]);
