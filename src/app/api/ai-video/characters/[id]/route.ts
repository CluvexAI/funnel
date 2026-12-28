// GET one character; PATCH {name?, gender?, hairNote?} renames or edits the notes; DELETE removes it and its photo and sheet (refused while a job is using it).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { unlink } from "node:fs/promises";
import path from "node:path";
import { done, failure, readJson } from "@/lib/auth/http";
import { characterBusy } from "@/lib/ai-video/characters/run";
import { editCharacter, getCharacter, publicCharacter, removeCharacter } from "@/lib/ai-video/characters/store";
import { removeUpload, uploadDir } from "@/lib/uploads/storage";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const nf = () => failure({ error: "Character not found.", code: "not_found", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const c = getCharacter((await params).id);
  return c ? done({ character: publicCharacter(c) }) : nf();
}, ["admin", "reseller"]);

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = (r.body ?? {}) as { name?: unknown; gender?: unknown; hairNote?: unknown };
  const out = editCharacter((await params).id, b);
  if (!out.ok) return failure({ error: out.error, code: out.status === 404 ? "not_found" : "invalid", status: out.status });
  return done({ character: publicCharacter(out.character) });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const c = getCharacter(id);
  if (!c) return nf();
  if (characterBusy(id) || c.status === "making") return failure({ error: "Something is still being made with this character. Try again when it is done.", code: "busy", status: 409 });
  removeCharacter(id);
  // The photo and the sheet were private to this workspace and nothing else uses them, so they go too (best effort).
  for (const up of [c.photoUpload, ...(c.extraPhotos ?? []), c.sheetUpload]) {
    const name = up?.replace("/api/uploads/", "");
    if (!name || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) continue;
    await removeUpload(name).catch(() => undefined);
    await unlink(path.join(/*turbopackIgnore: true*/ uploadDir(), name)).catch(() => undefined);
  }
  return done({});
}, ["admin", "reseller"]);
