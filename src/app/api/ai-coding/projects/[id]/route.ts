// One AI Coding Agent project: GET its details and recent runs, PATCH {name} renames it, PATCH {newSession: true} makes the agent forget the
// conversation so far (the files stay), DELETE forgets the project (files stay in the runner).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { projectAccess } from "@/lib/ai-coding/route-support";
import { deleteProject, renameProject, runsOf, setSession } from "@/lib/ai-coding/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  const p = a.project;
  return done({
    project: { id: p.id, name: p.name, createdAt: p.createdAt, updatedAt: p.updatedAt, runs: p.runs, credits: p.credits, canResume: !!p.sessionId },
    // Credits and tokens only: the dollar cost of a run is the platform's, not shown to a reseller
    history: runsOf(p.id).map((r) => ({ id: r.id, at: r.endedAt, ok: r.ok, credits: r.credits, note: r.note })),
  });
}, ["admin", "reseller"]);

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (r.body.newSession === true) {
    setSession(a.project.id, undefined);
    return done({ project: { id: a.project.id, name: a.project.name, canResume: false } });
  }
  const p = renameProject(a.project.id, r.body.name);
  return p ? done({ project: { id: p.id, name: p.name } }) : failure({ error: "Give the project a name.", code: "invalid", status: 400 });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  return deleteProject(a.project.id) ? done({}) : failure({ error: "Project not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);
