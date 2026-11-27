// POST /api/social/[brand]/setup { industry?, location? } - the first-run wizard is finished (or skipped): the details are saved and it is not shown again.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { finishSetup } from "@/lib/social/store-content";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = finishSetup((await ctx.params).brand, { industry: r.body.industry, location: r.body.location });
  return out.ok ? done({ ok: true }) : respond(out, "setup");
});
