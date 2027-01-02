// One reactivation. GET: the whole draft. PUT: saves changes. DELETE: removes it.
// Another workspace's id is simply not found: the store only ever reads the caller's own document.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { deleteReactivation, getReactivation, updateReactivation } from "@/lib/reactivation/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Reactivation not found.", code: "missing", status: 404 });

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const item = getReactivation((await ctx.params).id);
  return item ? done({ item }) : missing();
}, ["admin", "reseller"]);

export const PUT = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const saved = updateReactivation((await ctx.params).id, r.body);
  return saved.ok ? done({ item: saved.item }) : failure(saved);
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const out = deleteReactivation((await ctx.params).id);
  return out.ok ? done({}) : failure(out);
}, ["admin", "reseller"]);
