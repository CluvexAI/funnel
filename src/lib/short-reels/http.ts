// Short Video Reels: what the browser is allowed to see of a project and a reel (never the server file names), and the few helpers the routes share.
import { failure } from "@/lib/auth/http";
import type { ActionResult } from "./pipeline";
import { getProject, listCandidates, listLoops, listReels } from "./store";
import type { Project, Reel } from "./shared";

const url = (f: string | null) => (f ? `/api/uploads/${f}` : null);

export const publicProject = (p: Project) => {
  const { sourceFile, ...rest } = p;
  // The address of the uploaded video, so the studio can show it (the file name on the server is not shown).
  return { ...rest, sourceUrl: url(sourceFile) };
};

export function publicReels(projectId: string) {
  const cands = new Map(listCandidates(projectId).map((c) => [c.id, c]));
  return listReels(projectId).map((r: Reel) => {
    const c = cands.get(r.candidateId);
    const { file, thumb, thumbWide, ...rest } = r;
    return {
      ...rest, videoUrl: url(file), thumbUrl: url(thumb), thumbWideUrl: url(thumbWide),
      scores: c?.scores ?? null, virality: c?.virality ?? null, tam: c?.tam ?? null, momentEngine: c?.engine ?? null,
      loops: listLoops(r.id).map((l) => ({ loopNo: l.loopNo, passed: l.passed, goalMatch: l.verify.goalMatch, issues: l.verify.issues, fixes: l.verify.fixes, engine: l.verify.engine })),
    };
  });
}

export const projectOr404 = (id: string) => getProject(id);

/** An action result as a response. */
export function answer<T>(r: ActionResult<T>, key: string, ok: (v: T) => object = (v) => ({ [key]: v })): Response {
  if (r.ok) return Response.json({ ok: true, ...ok(r.value) }, { headers: { "Cache-Control": "no-store" } });
  return failure({ error: r.error, code: r.status === 404 ? "not_found" : r.status === 409 ? "conflict" : "invalid", status: r.status });
}

export const notFound = (what = "Project") => failure({ error: `${what} not found.`, code: "not_found", status: 404 });
