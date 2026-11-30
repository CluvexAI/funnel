// PATCH /api/social/[brand]/icps/[id] - edit the profile's fields, or { action: "primary" | "archive" | "duplicate" }. DELETE - remove it.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { reply } from "@/lib/social-ai/http";
import { archiveIcp, deleteIcp, duplicateIcp, setPrimaryIcp, updateIcp } from "@/lib/social-ai/store";

type Ctx = { params: Promise<{ brand: string; id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { brand, id } = await ctx.params;
  if (r.body.action === "primary") return reply(setPrimaryIcp(brand, id), "ok");
  if (r.body.action === "archive") return reply(archiveIcp(brand, id), "ok");
  if (r.body.action === "duplicate") return reply(duplicateIcp(brand, id), "icp");
  return reply(updateIcp(brand, id, r.body), "icp");
});

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { brand, id } = await ctx.params;
  return reply(deleteIcp(brand, id), "ok");
});
