// POST /api/thumbnails/[id]/variants/[vid]/quality: checks one variant as it is now with the Quality Assurance Engine (render, measure, score) and saves the report.
// No credits: it makes no AI picture. At most one model call reads the words, and with no model the built-in rules do.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { recheckVariant } from "@/lib/thumbnails/evaluate";
import { getProject, setQuality } from "@/lib/thumbnails/store";

type Ctx = { params: Promise<{ id: string; vid: string }> };
export const maxDuration = 60;

export const POST = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const { id, vid } = await params;
  const p = getProject(id);
  const v = p?.variants.find((x) => x.id === vid);
  if (!p || !v) return failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
  try {
    const checked = await recheckVariant(v, p.brief);
    const saved = setQuality(id, vid, checked);
    return saved.ok ? done({ project: saved.project, quality: checked.quality }) : failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
  } catch {
    return failure({ error: "The quality check could not run. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
