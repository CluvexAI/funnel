// PATCH /api/social/[brand]/comments/[id] { action: "read" } or { action: "reply", reply } - mark read, or reply (kept in Cluvex for a test account). DELETE - remove it.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { respond } from "@/lib/social/http";
import { deleteComment, markRead, replyToComment } from "@/lib/social/store-more";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  if (r.body.action === "reply") return respond(replyToComment(brand, id, r.body.reply), "comment");
  if (r.body.action === "read") return respond(markRead(brand, [id]), "result");
  return failure({ error: "Unknown action.", code: "invalid", status: 400 });
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = deleteComment(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "comment");
});
