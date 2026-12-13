// POST {kind: "image"|"video", prompt, model?, aspect?, seconds?}: charges the credits, starts the Kie AI task and returns the job. The screen then asks
// GET /api/ai-video/quick/jobs/[id] until it is done. Every choice is checked again here.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { publicJob } from "@/lib/ai-video/quick/jobs";
import { startJob } from "@/lib/ai-video/quick/run";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = await startJob(currentWorkspace(), r.body);
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done({ job: publicJob(out.job) }, { status: 201 });
}, ["admin", "reseller"]);
