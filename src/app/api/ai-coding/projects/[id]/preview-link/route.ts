// A link to the project's live preview on the preview origin. POST. Off unless the admin switched live preview on and the
// server has a preview origin. The link works for an hour and only while the project exists.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { LINK_TTL_MS, PREVIEW_PREFIX, previewOrigin, signPreview } from "@/lib/ai-coding/live-preview";
import { projectAccess } from "@/lib/ai-coding/route-support";
import { getPolicy } from "@/lib/ruflo/policy";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const a = await projectAccess(request, params);
  if (!a.ok) return a.response;
  const where = previewOrigin();
  if (!getPolicy().livePreview || !where) return failure({ error: "The live preview is not switched on.", code: "unavailable", status: 503 });
  const token = signPreview({ ws: a.ctx.ws ?? "agency", projectId: a.project.id });
  if (!token) return failure({ error: "The live preview is not set up.", code: "unavailable", status: 503 });
  return done({ url: `${where.origin}${PREVIEW_PREFIX}${token}/`, expiresInMinutes: Math.round(LINK_TTL_MS / 60_000) });
}, ["admin", "reseller"]);
