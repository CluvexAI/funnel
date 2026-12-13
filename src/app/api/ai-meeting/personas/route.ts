// AI Meeting personas: GET lists them, POST creates one (consent is recorded for another person's persona).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { createPersona, listPersonas } from "@/lib/ai-meeting/store";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ personas: listPersonas() });
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const g = guard(request, ["admin", "reseller"]);
  const by = (g.ok && g.user?.email) || "owner";
  const r = createPersona(j.body, by);
  return r.ok ? done({ persona: r.value }) : failure({ error: r.error, code: "invalid", status: r.status ?? 400 });
});
