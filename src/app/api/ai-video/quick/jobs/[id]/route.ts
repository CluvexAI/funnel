// GET: looks at the job's Kie AI task once and answers with its state (done: the saved picture or clip). DELETE: removes it from the list (the file stays in uploads).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { getJob, publicJob, removeJob } from "@/lib/ai-video/quick/jobs";
import { advanceJob } from "@/lib/ai-video/quick/run";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "That item was not found.", code: "not_found", status: 404 });
const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  if (!getJob(id)) return missing();
  const job = await advanceJob(currentWorkspace(), id);
  return job ? done({ job: publicJob(job) }, NO_STORE) : missing();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id } = await params;
  const job = getJob(id);
  if (!job) return missing();
  // A running job is not removed: its credits are settled when it finishes or fails.
  if (job.status === "running") return failure({ error: "Wait until it has finished.", code: "running", status: 409 });
  removeJob(id);
  return done({});
}, ["admin", "reseller"]);
