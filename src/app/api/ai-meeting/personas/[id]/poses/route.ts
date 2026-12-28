// The avatar postures: the same person in a relaxed base, five body gestures, a smile and an open mouth (real teeth and tongue), drawn by Kie AI from the face
// photo (and the character sheet, when there is one). The live meeting avatar switches between them while the AI speaks.
// POST   /api/ai-meeting/personas/[id]/poses -> { jobId }
// GET    /api/ai-meeting/personas/[id]/poses?job=<jobId> -> { status, step, done, total, error?, persona? (when finished) }
// DELETE /api/ai-meeting/personas/[id]/poses -> removes all the posture pictures

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona, setPersonaMedia } from "@/lib/ai-meeting/store";
import { consentLapsed, isPublicFigure } from "@/lib/ai-meeting/types";
import { readMedia, removeMedia } from "@/lib/ai-meeting/media";
import { poseJob, sheetConfigured, startPoses } from "@/lib/ai-meeting/character-sheet";
import { POSES, poseMedia } from "@/lib/ai-meeting/poses";

type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const bad = (error: string, status = 400) => failure({ error, code: "poses", status });

export const POST = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (!sheetConfigured()) return bad("The avatar postures are not set up: KIE_API_KEY is missing on the server.", 503);
  if (p.status !== "active" || consentLapsed(p)) return bad("This persona is not active, or the person's consent has lapsed.");
  if (isPublicFigure(p.name)) return bad("Avatar postures can't be made for a well-known public figure.");
  const photo = readMedia(id, "photo");
  if (!photo || !p.media?.photo) return bad("The postures are made from the persona's face photo. Add one in the Face step first.");
  const sheet = p.media?.sheet ? readMedia(id, "sheet") : null;
  const r = startPoses({ id, name: p.name, role: p.role }, { bytes: photo.bytes, mime: photo.mime }, sheet ? { bytes: sheet.bytes, mime: sheet.mime } : null);
  return r.ok ? done({ jobId: r.jobId }, NO_STORE) : bad(r.error, r.status);
});

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  const j = poseJob(request.nextUrl.searchParams.get("job") ?? "", id);
  if (!j) return failure({ error: "That job was not found.", code: "not_found", status: 404 });
  return done({ status: j.status, step: j.step, done: j.done, total: j.total, error: j.error, ...(j.status !== "working" ? { persona: p } : {}) }, NO_STORE);
});

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  if (!getPersona(id)) return failure({ error: "Not found.", code: "not_found", status: 404 });
  let last = getPersona(id)!;
  for (const d of POSES) { removeMedia(id, poseMedia(d.key)); const r = setPersonaMedia(id, poseMedia(d.key), null); if (r.ok) last = r.value; }
  return done({ persona: last }, NO_STORE);
});
