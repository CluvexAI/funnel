// PATCH /api/social/[brand]/groups/[id] { name, accountIds } - edit. DELETE - remove the group (its accounts stay).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, readJson } from "@/lib/auth/http";
import { deleteGroup, updateGroup } from "@/lib/social/store";
import { respond } from "@/lib/social/http";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  return respond(updateGroup(brand, id, r.body.name, r.body.accountIds), "group");
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  const out = deleteGroup(brand, id);
  return out.ok ? done({ ok: true }) : respond(out, "group");
});
