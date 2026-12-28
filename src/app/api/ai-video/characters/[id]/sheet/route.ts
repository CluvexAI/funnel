// POST: starts the character sheet for this character (charges the credits, starts the Kie AI edit task). The screen then looks at the job through
// GET /api/ai-video/quick/jobs/[id], and the character becomes ready when it is done.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { publicJob } from "@/lib/ai-video/quick/jobs";
import { startJob } from "@/lib/ai-video/quick/run";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

type Ctx = { params: Promise<{ id: string }> };

export const POST = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const out = await startJob(currentWorkspace(), { characterId: (await params).id, step: "sheet" });
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done({ job: publicJob(out.job) }, { status: 201 });
}, ["admin", "reseller"]);
