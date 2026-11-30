// Content Studio — research runs (plan §13 POST /clients/:id/research-runs).
// Triggers the Perplexity pipeline (4 lenses → validated, deduped, scored ideas with
// citations). GET lists recent runs + their raw output for owner verification.

import { connection } from "next/server";
import { NextResponse, type NextRequest } from "next/server";
import { jsonOk, readJsonBody, routeParams } from "@/lib/client-portals/api-helpers";
import { getCsDb } from "@/lib/content-studio/store";
import { runResearch, researchDue } from "@/lib/content-studio/research";
import { guardCs } from "@/lib/content-studio/guard";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "studio.view");
  if (!guard.ok) return guard.response;
  const db = getCsDb();
  const runs = db.researchRuns.filter((r) => r.portalId === portalId).sort((a, b) => b.createdAt - a.createdAt);
  return jsonOk({ runs, due: researchDue(db, portalId) });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ portalId: string }> },
): Promise<Response> {
  await connection();
  const { portalId } = await routeParams(params);
  const guard = guardCs(request, portalId, "research.run");
  if (!guard.ok) return guard.response;
  const body = await readJsonBody<{ competitors?: unknown }>(request).then((r) => (r.ok ? r.body : {}));
  const competitors = Array.isArray(body.competitors)
    ? body.competitors.filter((c): c is string => typeof c === "string").slice(0, 10)
    : [];

  const result = await runResearch(portalId, { competitors });
  if (!result.ok) return NextResponse.json({ ok: false, error: result.error, code: "research_failed" }, { status: 402 });
  return jsonOk({ run: result.run, ideas: result.ideas, provider: result.provider });
}
