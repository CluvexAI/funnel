import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { creditsFor } from "@/lib/credits/meter";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage, totalLimit } from "@/lib/workspace-quota";
import { aiImagesAvailable, modelAvailable } from "@/lib/thumbnails/generate";
import { countProjects, createProject, listProjects } from "@/lib/thumbnails/store";
import { cleanName, validateBrief } from "@/lib/thumbnails/validate";

export const GET = ownerRoute(async () => {
  await connection();
  const ws = currentWorkspace();
  const q = checkTotalCount(ws, "thumbnail-generator", countProjects());
  const c = creditsFor(ws, "thumbnail-ai");
  return done({
    projects: listProjects(), count: countProjects(), limit: totalLimit(ws, "thumbnail-generator"), canCreate: q.ok, blockedReason: q.ok ? "" : quotaMessage(q),
    credits: c.credits, price: c.price, model: modelAvailable(), aiImages: aiImagesAvailable(),
  });
}, ["admin", "reseller"]);

// {name?, brief}: starts a project. Nothing is generated yet; the wizard calls /generate next.
export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const ws = currentWorkspace();
  const q = checkTotalCount(ws, "thumbnail-generator", countProjects());
  if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });
  const brief = validateBrief(r.body.brief, ws);
  if (!brief.ok) return failure({ error: brief.error, code: "invalid", status: 400 });
  const name = cleanName(r.body.name) || brief.value.title.slice(0, 60);
  const p = createProject({ name, brief: brief.value });
  return done({ id: p.id, rev: p.rev }, { status: 201 });
}, ["admin", "reseller"]);
