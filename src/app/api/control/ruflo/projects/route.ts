// Admin > Ruflo > Projects and runs: every workspace's coding projects and the latest runs.
//   GET                          -> projects (all workspaces) and recent runs
//   POST {action:"delete", ws, projectId}   forget a project and its run log (audited); its files stay in the runner

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { recordAudit } from "@/lib/admin/audit";
import { allProjects, recentRuns, removeProject, wsLabel } from "@/lib/ruflo/projects-admin";

export const GET = adminRoute(async () => {
  await connection();
  return done({ projects: allProjects(), runs: recentRuns(100) }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (r.body.action !== "delete") return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  const out = removeProject(r.body.ws, r.body.projectId);
  if (!out.ok) return failure({ error: out.error, code: "refused", status: out.status });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "ruflo.project-delete", targetType: "coding-project", targetId: String(r.body.projectId), reason: `Deleted a coding project in workspace ${wsLabel(out.ws)}` });
  return done({ deleted: true });
});
