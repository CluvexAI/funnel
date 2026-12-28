// POST /api/ai-meeting/personas/[id]/eyes { x, y, gap } (fractions of the face photo: the point between the eyes and half the distance between them) places the eyes
// for blinking in the animated face; { reset: true } goes back to the estimate.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getPersona, setPersonaEyes } from "@/lib/ai-meeting/store";

type Ctx = { params: Promise<{ id: string }> };

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const p = getPersona(id);
  if (!p) return failure({ error: "Not found.", code: "not_found", status: 404 });
  if (p.status === "revoked") return failure({ error: "This persona's consent was withdrawn. Create a new one.", code: "invalid", status: 400 });
  const b = (await request.json().catch(() => ({}))) as { x?: unknown; y?: unknown; gap?: unknown; reset?: unknown };
  const r = b.reset === true ? setPersonaEyes(id, null) : setPersonaEyes(id, { x: b.x, y: b.y, gap: b.gap });
  return r.ok ? done({ persona: r.value }, { headers: { "Cache-Control": "no-store" } }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
