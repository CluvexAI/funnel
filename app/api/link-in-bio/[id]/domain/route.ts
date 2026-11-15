// GET/POST /api/link-in-bio/:id/domain: the owner's custom domain for one page. POST actions: connect (method "records", or "nameservers" for a
// main domain), verify (a real DNS or name-server lookup), remove.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { connectDomain, connectNameserverDomain, domainView, removeDomain, verifyDomain } from "@/lib/link-in-bio/domain";
import { nameserversAvailable } from "@/lib/link-in-bio/nameservers";
import { getPageById } from "@/lib/link-in-bio/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function GET_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const page = getPageById((await ctx.params).id);
  if (!page) return failure({ error: "Page not found.", code: "missing", status: 404 });
  return NextResponse.json({ ok: true, domain: page.domain ? domainView(page.domain, page.published) : null, nameserversAvailable: nameserversAvailable() });
}

async function POST_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const id = (await ctx.params).id;
  const body = (r.body ?? {}) as { action?: unknown; hostname?: unknown; method?: unknown };
  const out = body.action === "connect" ? (body.method === "nameservers" ? await connectNameserverDomain(id, body.hostname) : connectDomain(id, body.hostname))
    : body.action === "verify" ? await verifyDomain(id)
    : body.action === "remove" ? removeDomain(id)
    : null;
  if (!out) return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  return out.ok ? NextResponse.json({ ...out, nameserversAvailable: nameserversAvailable() }) : failure({ error: out.error, code: out.status === 404 ? "missing" : out.status === 409 ? "conflict" : out.status === 429 ? "rate_limited" : "invalid", status: out.status });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
