// AI Coding Agent projects of this workspace: GET lists them, POST {name} adds one.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { notReady } from "@/lib/ai-coding/route-support";
import { createProject, listProjects } from "@/lib/ai-coding/store";
import { ownerRoute } from "@/lib/workspace-guard";

const publicShape = (p: ReturnType<typeof listProjects>[number]) => ({ id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt, runs: p.runs, credits: p.credits, canResume: !!p.sessionId });

export const GET = ownerRoute(async () => {
  await connection();
  return done({ projects: listProjects().map(publicShape) });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const blocked = notReady();
  if (blocked) return blocked;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const c = createProject({ name: r.body.name });
  return c.ok ? done({ project: publicShape(c.project) }, { status: 201 }) : failure({ error: c.error, code: c.code, status: c.code === "limit" ? 409 : 400 });
}, ["admin", "reseller"]);
