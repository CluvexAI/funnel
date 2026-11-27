// POST /api/social/[brand]/opportunities/[id]/draft { platforms? } - three hooks, each written for the platform(s), critiqued and rewritten, and checked against the hard rules. Costs credits. Sends nothing.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";
import { unknownBrandAi } from "@/lib/social-ai/http";
import { draft } from "@/lib/social-ai/employee";
import { isPlatform } from "@/lib/social/shared";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string; id: string }> }) => {
  await connection();
  const r = await readJson(request);
  const platforms = "blocked" in r ? [] : (Array.isArray(r.body.platforms) ? r.body.platforms : []).filter(isPlatform).slice(0, 2);
  const { brand, id } = await ctx.params;
  const missing = unknownBrandAi(brand);
  if (missing) return missing;
  const out = await metered(currentWorkspace(), "social-ai", () => draft(brand, id, { platforms }));
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return out.value.ok ? done({ ok: true, ...out.value.value }) : failure({ error: out.value.error, code: out.value.status === 404 ? "not_found" : "invalid", status: out.value.status === 402 ? 402 : out.value.status });
});
