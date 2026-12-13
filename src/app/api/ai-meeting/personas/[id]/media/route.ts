// A persona's voice sample, face video and photo.
//   GET    ?kind=voice|video|photo           the file (for playback and preview), with Range support so audio and video can seek
//   PUT    ?kind=...&seconds=N  (raw body)   saves it (replacing the old one) and records its type, size and length
//   DELETE ?kind=...                         removes it
// Owner only, inside the caller's own workspace; the persona must be in that workspace.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona, setPersonaMedia } from "@/lib/ai-meeting/store";
import { MEDIA_RULES, checkUpload, isMediaKind, parseRange, readMedia, removeMedia, saveMedia } from "@/lib/ai-meeting/media";

type Ctx = { params: Promise<{ id: string }> };
const NO_STORE = { "Cache-Control": "private, no-store" };
const kindOf = (r: NextRequest) => { const k = r.nextUrl.searchParams.get("kind"); return isMediaKind(k) ? k : null; };

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const kind = kindOf(request);
  if (!kind || !getPersona(id)) return failure({ error: "Not found.", code: "not_found", status: 404 });
  const m = readMedia(id, kind);
  if (!m) return failure({ error: "Nothing saved yet.", code: "not_found", status: 404 });
  const size = m.bytes.length;
  const range = parseRange(request.headers.get("range"), size);
  const base = { "Content-Type": m.mime, "Accept-Ranges": "bytes", "X-Content-Type-Options": "nosniff", ...NO_STORE };
  if (range) {
    return new Response(new Uint8Array(m.bytes.subarray(range.start, range.end + 1)), { status: 206, headers: { ...base, "Content-Range": `bytes ${range.start}-${range.end}/${size}`, "Content-Length": String(range.end - range.start + 1) } });
  }
  return new Response(new Uint8Array(m.bytes), { status: 200, headers: { ...base, "Content-Length": String(size) } });
});

export const PUT = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const kind = kindOf(request);
  const persona = getPersona(id);
  if (!kind || !persona) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (persona.status === "revoked") return failure({ error: "This persona's consent was withdrawn. Create a new one.", code: "invalid", status: 400 });
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MEDIA_RULES[kind].maxBytes) return failure({ error: checkUpload(kind, request.headers.get("content-type"), declared) ?? "That file is too large.", code: "too_large", status: 413 });
  const bytes = Buffer.from(await request.arrayBuffer());
  const mime = request.headers.get("content-type");
  const bad = checkUpload(kind, mime, bytes.length);
  if (bad) return failure({ error: bad, code: "invalid", status: bytes.length > MEDIA_RULES[kind].maxBytes ? 413 : 415 });
  const saved = saveMedia(id, kind, bytes, mime ?? "");
  if (!saved) return failure({ error: "That file type is not supported.", code: "invalid", status: 415 });
  const secondsRaw = Number(request.nextUrl.searchParams.get("seconds"));
  const seconds = Number.isFinite(secondsRaw) && secondsRaw > 0 ? Math.min(Math.round(secondsRaw), 6 * 3600) : undefined;
  const r = setPersonaMedia(id, kind, { ...saved, ...(seconds ? { seconds } : {}) });
  return r.ok ? done({ persona: r.value }, { headers: NO_STORE }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});

export const DELETE = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const kind = kindOf(request);
  if (!kind || !getPersona(id)) return failure({ error: "Not found.", code: "not_found", status: 404 });
  removeMedia(id, kind);
  const r = setPersonaMedia(id, kind, null);
  return r.ok ? done({ persona: r.value }, { headers: NO_STORE }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
