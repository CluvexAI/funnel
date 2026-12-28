// The ranking log of one project. POST {keyword, position (1-100 or empty), date?, page?} adds a reading; DELETE ?entry= removes one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { addRank, rankRows, removeRank } from "@/lib/seo-geo/projects";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const status = (code: string) => (code === "not_found" ? 404 : 400);

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const p = addRank((await params).id, r.body);
  return p.ok ? done({ ranks: p.value.ranks, rankRows: rankRows(p.value.ranks) }, { status: 201 }) : failure({ error: p.error, code: p.code, status: status(p.code) });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const p = removeRank((await params).id, new URL(request.url).searchParams.get("entry") ?? "");
  return p.ok ? done({ ranks: p.value.ranks, rankRows: rankRows(p.value.ranks) }) : failure({ error: p.error, code: p.code, status: status(p.code) });
}, ["admin", "reseller"]);
