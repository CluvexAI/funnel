// POST /api/social/[brand]/comments/read { ids: [...] | "all" } - mark comments read.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond } from "@/lib/social/http";
import { markRead } from "@/lib/social/store-more";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ brand: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const ids = r.body.ids === "all" ? "all" : Array.isArray(r.body.ids) ? r.body.ids.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
  return respond(markRead((await ctx.params).brand, ids), "result");
});
