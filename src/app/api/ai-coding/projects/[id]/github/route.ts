// Push a project to one of the repositories the reseller let the GitHub app into. POST {repo: "owner/name", message?}.
// Every file goes as its exact bytes (images and fonts included). Files this project pushed earlier and has since removed
// are removed from the repository too; nothing else in it is touched.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { aiCodingEnabled } from "@/lib/ai-coding/config";
import { LIMITS, REPO, pushFiles, pushable, status, type PushFile } from "@/lib/ai-coding/github";
import { callRunner } from "@/lib/ai-coding/runner";
import { projectAccess, runnerFailure, upstreamFailure } from "@/lib/ai-coding/route-support";
import { getPolicy } from "@/lib/ruflo/policy";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  if (!aiCodingEnabled() || !getPolicy().github) return failure({ error: "GitHub is not switched on.", code: "unavailable", status: 503 });
  const a = await projectAccess(request, params, "plan");
  if (!a.ok) return a.response;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const repo = typeof r.body.repo === "string" ? r.body.repo.trim() : "";
  if (!REPO.test(repo)) return failure({ error: "Choose one of your repositories.", code: "invalid", status: 400 });
  if (!status().connected) return failure({ error: "Connect GitHub first.", code: "not_connected", status: 409 });

  try {
    const tree = await callRunner(a.ctx, "/tree", { timeoutMs: 15_000, signal: request.signal });
    if (!tree.ok) return upstreamFailure(tree);
    const listed = (((await tree.json()) as { files?: unknown }).files ?? []) as unknown[];
    const paths = listed.filter((p): p is string => typeof p === "string" && pushable(p));
    if (paths.length > LIMITS.files) return failure({ error: `A push can carry up to ${LIMITS.files} files.`, code: "too_big", status: 413 });
    const files: PushFile[] = [];
    for (const path of paths) {
      const res = await callRunner(a.ctx, `/file?path=${encodeURIComponent(path)}&encoding=base64`, { timeoutMs: 30_000, signal: request.signal });
      if (!res.ok) continue; // over 5 MB, or not readable: left out and counted below
      const body = (await res.json().catch(() => null)) as { content?: unknown; size?: unknown } | null;
      if (typeof body?.content === "string" && typeof body.size === "number") files.push({ path, base64: body.content, bytes: body.size });
    }
    const out = await pushFiles({ projectId: a.project.id, repo, message: typeof r.body.message === "string" ? r.body.message : "", files });
    if (!out.ok) return failure({ error: out.error, code: "github", status: out.status });
    return done({ url: out.url, count: out.count, deleted: out.deleted, skipped: paths.length - files.length });
  } catch (error) {
    return runnerFailure(error);
  }
}, ["admin", "reseller"]);
