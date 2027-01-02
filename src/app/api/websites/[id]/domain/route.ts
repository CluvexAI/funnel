import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { nameserversAvailable } from "@/lib/link-in-bio/nameservers";
import { ownerRoute } from "@/lib/workspace-guard";
import { domainSetup } from "@/lib/websites/domain-setup";
import { currentWorkspace } from "@/lib/workspace-context";
import { connectSiteDomain, connectSiteNameservers, removeSiteDomain, siteDomainView, verifySiteDomain } from "@/lib/websites/domain";
import { getSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string }> };

// GET/POST /api/websites/:id/domain: a website's own web address. POST actions: connect (method "records", or "nameservers" for a main
// domain), verify (a real DNS or name-server lookup), remove. Same replies as the Link in Bio domain panel, so it can be reused as is.
export const GET = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const s = getSite((await params).id);
  if (!s) return failure({ error: "Website not found.", code: "not_found", status: 404 });
  const nameservers = nameserversAvailable();
  const setup = await domainSetup({ admin: currentWorkspace() === null, nameservers });
  return done({ domain: siteDomainView(s), nameserversAvailable: nameservers, setup });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await params).id;
  const body = r.body as { action?: unknown; hostname?: unknown; method?: unknown };
  const out = body.action === "connect" ? (body.method === "nameservers" ? await connectSiteNameservers(id, body.hostname) : connectSiteDomain(id, body.hostname))
    : body.action === "verify" ? await verifySiteDomain(id)
    : body.action === "remove" ? removeSiteDomain(id)
    : null;
  if (!out) return failure({ error: "Unknown action.", code: "invalid", status: 400 });
  if (!out.ok) return failure({ error: out.error, code: out.status === 404 ? "not_found" : out.status === 409 ? "conflict" : out.status === 429 ? "throttled" : "invalid", status: out.status });
  const res = NextResponse.json({ ...out, nameserversAvailable: nameserversAvailable() });
  res.headers.set("Cache-Control", "no-store");
  return res;
}, ["admin", "reseller"]);
