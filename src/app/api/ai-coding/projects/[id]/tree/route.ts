// The files of a project (paths only). GET.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { callRunner } from "@/lib/ai-coding/runner";
import { projectAccess, runnerFailure, upstreamFailure } from "@/lib/ai-coding/route-support";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  try {
    const res = await callRunner(a.ctx, "/tree", { timeoutMs: 15_000, signal: request.signal });
    if (!res.ok) return upstreamFailure(res);
    const body = (await res.json()) as { files?: unknown };
    return done({ files: Array.isArray(body.files) ? body.files.filter((f): f is string => typeof f === "string").slice(0, 1000) : [] });
  } catch (error) {
    return runnerFailure(error);
  }
}, ["admin", "reseller"]);
