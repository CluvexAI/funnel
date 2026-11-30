// POST /api/thumbnails/[id]/generate {count: 4 | 6 | 8}: plans the variants, writes the words, makes the backgrounds and saves the result.
// Costs `thumbnail-ai` credits only for what is really used: one for the AI copy (when a model is set up) and one per AI background. Refunded if the run fails.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { metered } from "@/lib/credits/meter";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { runGeneration, runUnits } from "@/lib/thumbnails/generate";
import { addVariants, getProject, setStatus } from "@/lib/thumbnails/store";
import { cleanCount } from "@/lib/thumbnails/variants";

type Ctx = { params: Promise<{ id: string }> };
export const maxDuration = 120;

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id } = await params;
  const p = getProject(id);
  if (!p) return failure({ error: "Thumbnail project not found.", code: "not_found", status: 404 });
  const ws = currentWorkspace();
  const count = cleanCount(r.body.count);
  const units = runUnits(p.brief, count);
  setStatus(id, "generating");
  try {
    const run = () => runGeneration(p.brief, count, ws);
    const m = units > 0 ? await metered(ws, "thumbnail-ai", run, { units }) : ({ ok: true as const, value: await run() });
    if (!m.ok) { setStatus(id, p.variants.length ? "ready" : "draft"); return failure({ error: m.error, code: m.code, status: m.status }); }
    const saved = addVariants(id, m.value.variants);
    if (!saved.ok) return failure({ error: "That project is gone.", code: "not_found", status: 404 });
    return done({ project: saved.project, engine: m.value.engine, fallbacks: m.value.fallbacks, charged: units });
  } catch {
    setStatus(id, p.variants.length ? "ready" : "failed", "The thumbnails could not be made. Your credits were returned. Try again.");
    return failure({ error: "The thumbnails could not be made. Any credits were returned. Try again.", code: "failed", status: 502 });
  }
}, ["admin", "reseller"]);
