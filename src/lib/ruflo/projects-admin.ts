// Admin view of every workspace's coding projects and runs. Reads and deletes go through each workspace's own store, so
// nothing here can write into another workspace's data by accident. Deleting forgets the project and its run log; its
// files stay in the runner until cleared there.

import { deleteProject, getProject, listProjects, runsOf, type CodingProject, type RunRecord } from "@/lib/ai-coding/store";
import { allWorkspaces, runInWorkspace } from "@/lib/workspace-context";
import { PROJECT_ID } from "@/lib/ai-coding/store";

export interface AdminProject extends CodingProject { ws: string | null }

export const wsLabel = (ws: string | null): string => ws ?? "agency";
const sameWs = (a: string | null, b: unknown): boolean => (b === "agency" || b === null || b === undefined ? a === null : a === b);

export function allProjects(): AdminProject[] {
  const out: AdminProject[] = [];
  for (const ws of allWorkspaces()) out.push(...runInWorkspace(ws, () => listProjects()).map((p) => ({ ...p, ws })));
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function recentRuns(limit = 100): (RunRecord & { ws: string | null; project: string })[] {
  const out: (RunRecord & { ws: string | null; project: string })[] = [];
  for (const ws of allWorkspaces()) {
    runInWorkspace(ws, () => {
      for (const p of listProjects()) for (const r of runsOf(p.id, 30)) out.push({ ...r, ws, project: p.name });
    });
  }
  return out.sort((a, b) => b.endedAt - a.endedAt).slice(0, limit);
}

export function removeProject(wsValue: unknown, projectId: unknown): { ok: true; ws: string | null } | { ok: false; error: string; status: number } {
  if (typeof projectId !== "string" || !PROJECT_ID.test(projectId)) return { ok: false, error: "That project id is not valid.", status: 400 };
  const ws = allWorkspaces().find((w) => sameWs(w, wsValue));
  if (ws === undefined) return { ok: false, error: "That workspace was not found.", status: 404 };
  const gone = runInWorkspace(ws, () => (getProject(projectId) ? deleteProject(projectId) : false));
  return gone ? { ok: true, ws } : { ok: false, error: "That project was not found.", status: 404 };
}
