// One project: PATCH {name} renames it, DELETE removes it and its ranking log (scans and keywords of the website are kept).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { deleteProject, renameProject } from "@/lib/seo-geo/projects";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const p = renameProject((await params).id, r.body.name);
  return p.ok ? done({ project: p.value }) : failure({ error: p.error, code: p.code, status: p.code === "not_found" ? 404 : 400 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  return deleteProject((await params).id) ? done({}) : failure({ error: "That project was not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);
