// SEO workspace projects: GET lists them (rank rows included), POST {url, name?} adds a website.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { createProject, listProjects, rankRows } from "@/lib/seo-geo/projects";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async () => {
  await connection();
  return done({ projects: listProjects().map((p) => ({ id: p.id, name: p.name, host: p.host, createdAt: p.createdAt, ranks: p.ranks, rankRows: rankRows(p.ranks), backlinks: p.backlinks ?? [] })) });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const c = createProject({ url: r.body.url, name: r.body.name });
  return c.ok ? done({ project: c.value }, { status: 201 }) : failure({ error: c.error, code: c.code, status: c.code === "exists" ? 409 : c.code === "limit" ? 409 : 400 });
}, ["admin", "reseller"]);
