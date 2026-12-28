// GET: this workspace's characters, with the prices and credits the screen shows. POST (multipart: file, name, gender?, hairNote?, consent=1): adds a character from
// one photo. The photo is checked (a real PNG, JPG or WebP, at most 10 MB), kept as a private workspace upload, and nothing is charged until a sheet is made.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { kieConfigured } from "@/lib/ai-images/kie";
import { creditsFor } from "@/lib/credits/meter";
import { characterPrices } from "@/lib/ai-video/characters/run";
import { createCharacter, listCharacters, MAX_CHARACTERS, MAX_PHOTOS, publicCharacter, removeCharacter } from "@/lib/ai-video/characters/store";
import { MAX_IMAGE_BYTES, sniffImage } from "@/lib/ai-video/quick/images";
import { recordUploadOwner } from "@/lib/uploads/owners";
import { newStoredName } from "@/lib/uploads/rules";
import { removeUpload, saveUploadBytes } from "@/lib/uploads/storage";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

export const GET = ownerRoute(async () => {
  await connection();
  const ws = currentWorkspace();
  const c = creditsFor(ws, "ai-video-image");
  return done({ configured: kieConfigured(), credits: c.credits, prices: characterPrices(), max: MAX_CHARACTERS, characters: listCharacters().map(publicCharacter) }, { headers: { "Cache-Control": "no-store" } });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const form = await request.formData().catch(() => null);
  // "file" can be sent up to MAX_PHOTOS times: the first is the main photo, the others are extra references.
  const files = (form?.getAll("file") ?? []).filter((f): f is File => typeof f !== "string");
  if (!files.length) return failure({ error: "Choose a photo of the person.", code: "invalid", status: 400 });
  if (files.length > MAX_PHOTOS) return failure({ error: `Use at most ${MAX_PHOTOS} photos.`, code: "invalid", status: 400 });
  if (form?.get("consent") !== "1") return failure({ error: "Confirm that you have the right to use this person's photo.", code: "invalid", status: 400 });
  const photos: { name: string; bytes: Buffer; type: string }[] = [];
  for (const file of files) {
    if (file.size > MAX_IMAGE_BYTES) return failure({ error: "A photo is over 10 MB. Use a smaller one.", code: "invalid", status: 400 });
    const bytes = Buffer.from(await file.arrayBuffer());
    const type = sniffImage(bytes);
    if (!type) return failure({ error: "Use PNG, JPG or WebP photos.", code: "invalid", status: 400 });
    photos.push({ name: newStoredName(type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg"), bytes, type });
  }
  // Check the name and the limits before anything is stored, so a refused character leaves no file behind.
  const made = createCharacter({ name: form?.get("name"), gender: form?.get("gender"), hairNote: form?.get("hairNote"), photoUpload: `/api/uploads/${photos[0].name}`, extraPhotos: photos.slice(1).map((x) => `/api/uploads/${x.name}`) });
  if (!made.ok) return failure({ error: made.error, code: "invalid", status: made.status });
  const saved: string[] = [];
  try {
    for (const x of photos) { await saveUploadBytes(x.name, x.bytes, x.type); saved.push(x.name); recordUploadOwner(x.name, currentWorkspace()); }
  } catch {
    removeCharacter(made.character.id);
    for (const n of saved) await removeUpload(n).catch(() => undefined);
    return failure({ error: "The photos could not be saved. Try again.", code: "storage", status: 502 });
  }
  return done({ character: publicCharacter(made.character) }, { status: 201 });
}, ["admin", "reseller"]);
