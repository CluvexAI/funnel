// Leads saved from Lead Finder / AI Audit searches, to audit later.
//   GET    → {leads}
//   POST   {businesses: FoundBusiness[]} → {added, existing, skipped}   (bulk save)
//   DELETE {ids: string[]} → {removed}

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { listSaved, removeSaved, saveLeads, MAX_SAVED } from "@/lib/ai-audit/saved";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return NextResponse.json({ ok: true, leads: listSaved(), max: MAX_SAVED });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  if (!Array.isArray(r.body.businesses) || r.body.businesses.length === 0) return failure({ error: "Pick at least one business to save.", code: "invalid", status: 400 });
  return NextResponse.json({ ok: true, ...saveLeads(r.body.businesses) });
}

async function DELETE_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const ids = Array.isArray(r.body.ids) ? r.body.ids.filter((x): x is string => typeof x === "string") : [];
  return NextResponse.json({ ok: true, removed: removeSaved(ids) });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
export const DELETE = ownerRoute(DELETE_);
