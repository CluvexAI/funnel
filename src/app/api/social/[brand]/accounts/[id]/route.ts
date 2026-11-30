// PATCH /api/social/[brand]/accounts/[id] { syncPosts } - the "Sync posts" switch. DELETE - disconnect the account.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { removeAccount, setSyncPosts } from "@/lib/social/store";
import { publicAccount, respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  const out = setSyncPosts(brand, id, r.body.syncPosts === true);
  return out.ok ? done({ ok: true, account: publicAccount(out.value) }) : respond(out, "account");
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = removeAccount(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "account");
});
