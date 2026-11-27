// PATCH /api/social/[brand]/recurring/[id] { status: "active" | "paused" } - pause or resume. DELETE (?withPosts=1) - remove the rule, and also the posts of it still waiting.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { deleteRecurring, setRecurringStatus } from "@/lib/social/store-content";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (r.body.status !== "active" && r.body.status !== "paused") return failure({ error: "Choose active or paused.", code: "invalid", status: 400 });
  const { brand, id } = await ctx.params;
  return respond(setRecurringStatus(brand, id, r.body.status), "rule");
});

export const DELETE = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = deleteRecurring(brand, id, request.nextUrl.searchParams.get("withPosts") === "1");
  return out.ok ? done({ ok: true }) : respond(out, "rule");
});
