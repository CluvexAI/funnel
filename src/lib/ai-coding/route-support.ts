// Shared by the AI Coding Agent routes: who is calling, is the tool ready, which project is it, and how a runner failure
// is shown. The workspace and user always come from the signed-in account, never from the request.

import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { currentWorkspace } from "@/lib/workspace-context";
import { unavailableReason } from "./config";
import { RunnerDown, type RunContext } from "./runner";
import { getProject, PROJECT_ID, type CodingProject } from "./store";

export interface Caller { ws: string | null; userId: string | null }

export function callerOf(request: NextRequest): Caller {
  const g = guard(request, ["admin", "reseller"]);
  return { ws: currentWorkspace(), userId: g.ok ? g.user?.id ?? null : null };
}

/** A ready-made refusal when the tool is switched off or not connected, else null. */
export function notReady(): Response | null {
  const why = unavailableReason();
  return why ? failure({ error: why, code: "unavailable", status: 503 }) : null;
}

export type ProjectAccess = { ok: true; project: CodingProject; ctx: RunContext } | { ok: false; response: Response };

/** The project in the URL, if it belongs to this workspace (the store is per workspace, so a foreign id is simply unknown). */
export async function projectAccess(request: NextRequest, params: Promise<{ id: string }>, mode?: "plan" | "edit"): Promise<ProjectAccess> {
  const blocked = notReady();
  if (blocked) return { ok: false, response: blocked };
  const id = (await params).id;
  const project = PROJECT_ID.test(id) ? getProject(id) : null;
  if (!project) return { ok: false, response: failure({ error: "Project not found.", code: "not_found", status: 404 }) };
  const who = callerOf(request);
  return { ok: true, project, ctx: { ws: who.ws, userId: who.userId, projectId: project.id, mode } };
}

/** What a runner problem looks like to the person using the tool. Messages from the runner are its own plain sentences. */
export function runnerFailure(error: unknown): Response {
  if (error instanceof RunnerDown) return failure({ error: error.message, code: "runner_down", status: 503 });
  return failure({ error: "The coding agent could not be reached.", code: "runner_error", status: 502 });
}

const PASS = new Set([400, 403, 404, 409, 413, 429]);
/** Turn a non-OK runner answer into our error shape. */
export async function upstreamFailure(res: Response): Promise<Response> {
  let message = "";
  try {
    const body = (await res.json()) as { error?: unknown };
    message = typeof body.error === "string" ? body.error.slice(0, 200) : "";
  } catch { /* not JSON */ }
  const status = PASS.has(res.status) ? res.status : 502;
  return failure({ error: message || "The coding agent refused that.", code: status === 409 ? "busy" : status === 413 ? "storage" : "runner_error", status });
}
