// POST /api/ai-meeting/content: drafts the detailed content of a meeting for a persona. Nothing is saved: the owner edits it first, then saves it with the persona.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { generateContent } from "@/lib/ai-meeting/content-gen";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const j = await readJson(request);
  if ("blocked" in j) return j.blocked;
  const r = await generateContent(j.body);
  return r.ok ? done({ content: r.content }, { headers: { "Cache-Control": "no-store" } }) : failure({ error: r.error, code: "invalid", status: r.status });
});
