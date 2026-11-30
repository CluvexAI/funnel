import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { createPage, listPages, pageLimit } from "@/lib/link-in-bio/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return NextResponse.json({ ok: true, pages: listPages(), limit: pageLimit() });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = createPage(r.body);
  return out.ok ? NextResponse.json({ ok: true, page: out.page }) : failure({ error: out.error, code: out.code ?? "invalid", status: out.code === "quota" ? 429 : 400 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
