// POST /api/ai-meeting/personas/[id]/mouth { x, y } (fractions of the face photo) places the mouth for the animated face; { reset: true } puts it back to the default.
// Add `video: true` to place the mouth in the persona's face video instead (used by the live lip-sync), or `pose: true` for the avatar posture pictures.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona, setPersonaMouth } from "@/lib/ai-meeting/store";

type Ctx = { params: Promise<{ id: string }> };

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (p.status === "revoked") return failure({ error: "This persona's consent was withdrawn. Create a new one.", code: "invalid", status: 400 });
  const b = (await request.json().catch(() => ({}))) as { x?: unknown; y?: unknown; reset?: unknown; video?: unknown; pose?: unknown };
  const target = b.pose === true ? "pose" : b.video === true ? "video" : "photo";
  const r = b.reset === true ? setPersonaMouth(id, null, target) : setPersonaMouth(id, { x: b.x, y: b.y }, target);
  return r.ok ? done({ persona: r.value }, { headers: { "Cache-Control": "no-store" } }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
