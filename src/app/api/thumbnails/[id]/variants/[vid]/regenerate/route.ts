// POST /api/thumbnails/[id]/variants/[vid]/regenerate {keepLayout?, keepPalette?}: new words and a new background for one variant ("more like this").
// Costs `thumbnail-ai` credits for what is really used (copy with a model, an AI background); refunded on failure.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { regenerateOne, runUnits } from "@/lib/thumbnails/generate";
import { getProject, replaceVariant } from "@/lib/thumbnails/store";

type Ctx = { params: Promise<{ id: string; vid: string }> };
export const maxDuration = 90;

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id, vid } = await params;
  const p = getProject(id);
  const old = p?.variants.find((v) => v.id === vid);
  if (!p || !old) return failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
  const ws = currentWorkspace();
  const units = runUnits(p.brief, 1);
  try {
    const run = () => regenerateOne(p.brief, old, { layout: r.body.keepLayout !== false, palette: r.body.keepPalette !== false }, ws);
    const m = units > 0 ? await metered(ws, "thumbnail-ai", run, { units }) : ({ ok: true as const, value: await run() });
    if (!m.ok) return failure({ error: m.error, code: m.code, status: m.status });
    const saved = replaceVariant(id, vid, m.value);
    return saved.ok ? done({ project: saved.project, charged: units }) : failure({ error: "That thumbnail was not found.", code: "not_found", status: 404 });
  } catch {
    return failure({ error: "The new version could not be made. Any credits were returned. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
