// POST /api/social/[brand]/candidates/[id]/reject { reason? } - reject a draft. The reason is kept as a lesson.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { rejectDraft } from "@/lib/social-ai/employee";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string; id: string }> }) => {
  await connection();
  const r = await readJson(request);
  const reason = "blocked" in r ? "" : typeof r.body.reason === "string" ? r.body.reason : "";
  const { brand, id } = await ctx.params;
  const out = rejectDraft(brand, id, reason);
  return out.ok ? done({ ok: true, candidate: out.value }) : failure({ error: out.error, code: out.status === 404 ? "not_found" : "conflict", status: out.status });
});
