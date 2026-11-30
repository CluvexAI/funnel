// POST /api/social/[brand]/candidates/[id]/rewrite { note } - rewrite the draft once more, following the person's note. Costs credits.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { rewrite } from "@/lib/social-ai/employee";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string; id: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  const note = typeof r.body.note === "string" ? r.body.note.trim() : "";
  if (!note) return failure({ error: "Say what to change.", code: "invalid", status: 400 });
  const out = await metered(currentWorkspace(), "social-ai", () => rewrite(brand, id, note));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return out.value.ok ? done({ ok: true, candidate: out.value.value }) : failure({ error: out.value.error, code: out.value.status === 404 ? "not_found" : "invalid", status: out.value.status === 402 ? 402 : out.value.status });
});
