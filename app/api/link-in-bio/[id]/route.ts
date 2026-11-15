import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { releaseZone } from "@/lib/link-in-bio/domain";
import { deletePage, getPageById, updatePage } from "@/lib/link-in-bio/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function PUT_(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = updatePage((await ctx.params).id, r.body);
  return out.ok ? NextResponse.json({ ok: true, page: out.page }) : failure({ error: out.error, code: out.status === 404 ? "missing" : "invalid", status: out.status });
}

async function DELETE_(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const id = (await ctx.params).id;
  const domain = getPageById(id)?.domain;
  const gone = deletePage(id);
  if (gone) releaseZone(domain); // a name-server domain's zone at the DNS provider goes with the page
  return gone ? NextResponse.json({ ok: true }) : failure({ error: "Page not found.", code: "missing", status: 404 });
}

export const PUT = ownerRoute(PUT_);
export const DELETE = ownerRoute(DELETE_);
