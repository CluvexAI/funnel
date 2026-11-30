// PATCH /api/social/[brand]/review-rules/[id] { status } - pause or resume. DELETE - remove the rule.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond } from "@/lib/social/http";
import { deleteReviewRule, setReviewRuleStatus } from "@/lib/social/store-more";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (r.body.status !== "active" && r.body.status !== "paused") return failure({ error: "Choose active or paused.", code: "invalid", status: 400 });
  const { brand, id } = await ctx.params;
  return respond(setReviewRuleStatus(brand, id, r.body.status), "rule");
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = deleteReviewRule(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "rule");
});
