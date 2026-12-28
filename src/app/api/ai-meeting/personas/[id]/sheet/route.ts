// POST   /api/ai-meeting/personas/[id]/sheet -> { jobId }: starts a character sheet (one picture of the persona from every side, with expressions) made from its face photo.
// GET    /api/ai-meeting/personas/[id]/sheet?job=<jobId> -> { status, step, error?, persona? (when done) }: poll until status is done or failed. The finished sheet is the persona's "sheet" picture
//        (GET /api/ai-meeting/personas/[id]/media?kind=sheet).
// DELETE /api/ai-meeting/personas/[id]/sheet -> removes the saved sheet.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona, setPersonaMedia } from "@/lib/ai-meeting/store";
import { consentLapsed, isPublicFigure } from "@/lib/ai-meeting/types";
import { readMedia, removeMedia } from "@/lib/ai-meeting/media";
import { sheetConfigured, sheetJob, startSheet } from "@/lib/ai-meeting/character-sheet";

type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const bad = (error: string, status = 400) => failure({ error, code: "sheet", status });

export const POST = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (!sheetConfigured()) return bad("The character sheet is not set up: KIE_API_KEY is missing on the server.", 503);
  if (p.status !== "active" || consentLapsed(p)) return bad("This persona is not active, or the person's consent has lapsed.");
  // A likeness is only drawn for a person who agreed to it, and never for a well-known public figure.
  if (isPublicFigure(p.name)) return bad("A character sheet can't be made for a well-known public figure.");
  const photo = readMedia(id, "photo");
  if (!photo || !p.media?.photo) return bad("The character sheet is made from the persona's face photo. Add one in the Face step first.");
  const r = startSheet({ id, name: p.name, role: p.role }, { bytes: photo.bytes, mime: photo.mime });
  return r.ok ? done({ jobId: r.jobId }, NO_STORE) : bad(r.error, r.status);
});

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  const j = sheetJob(request.nextUrl.searchParams.get("job") ?? "", id);
  if (!j) return failure({ error: "That character sheet job was not found.", code: "not_found", status: 404 });
  return done({ status: j.status, step: j.step, error: j.error, ...(j.status === "done" ? { persona: p } : {}) }, NO_STORE);
});

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  if (!getPersona(id)) return failure({ error: "Not found.", code: "not_found", status: 404 });
  removeMedia(id, "sheet");
  const r = setPersonaMedia(id, "sheet", null);
  return r.ok ? done({ persona: r.value }, NO_STORE) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
