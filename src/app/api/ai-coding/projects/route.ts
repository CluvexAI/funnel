// AI Coding Agent projects of this workspace: GET lists them (and the kinds a new one can start as), POST {name, kind?} adds one.
// A kind other than "blank" writes real starter files into the project (lib/ai-coding/templates.ts). If they cannot be written the
// project is not kept, so there is never a half-made project.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { callerOf, notReady } from "@/lib/ai-coding/route-support";
import { callRunner } from "@/lib/ai-coding/runner";
import { createProject, deleteProject, listProjects } from "@/lib/ai-coding/store";
import { kindsList, seedProject } from "@/lib/ai-coding/templates";
import { ownerRoute } from "@/lib/workspace-guard";

const publicShape = (p: ReturnType<typeof listProjects>[number]) => ({ id: p.id, name: p.name, kind: p.kind ?? "blank", createdAt: p.createdAt, updatedAt: p.updatedAt, runs: p.runs, credits: p.credits, canResume: !!p.sessionId });

export const GET = ownerRoute(async () => {
  await connection();
  return done({ projects: listProjects().map(publicShape), kinds: kindsList() });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const blocked = notReady();
  if (blocked) return blocked;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const c = createProject({ name: r.body.name, kind: r.body.kind });
  if (!c.ok) return failure({ error: c.error, code: c.code, status: c.code === "limit" ? 409 : 400 });

  const kind = c.project.kind ?? "blank";
  if (kind !== "blank") {
    const who = callerOf(request);
    const ctx = { ws: who.ws, userId: who.userId, projectId: c.project.id };
    const seeded = await seedProject(kind, c.project.name, async (file) => {
      try {
        const res = await callRunner(ctx, "/file", { method: "PUT", body: { path: file.path, content: file.content, expected: null }, timeoutMs: 15_000, signal: request.signal });
        return res.ok ? { ok: true } : { ok: false, error: res.status === 413 ? "This project's storage is too small for the starter files." : undefined };
      } catch {
        return { ok: false, error: "The coding agent is not running. Try again in a moment." };
      }
    });
    if (!seeded.ok) {
      deleteProject(c.project.id);
      return failure({ error: seeded.error ?? "The starter files could not be written.", code: "runner_error", status: 502 });
    }
  }
  return done({ project: publicShape(c.project) }, { status: 201 });
}, ["admin", "reseller"]);
