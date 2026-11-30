import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { appBaseUrl } from "@/lib/auth/mail";
import { ownerRoute } from "@/lib/workspace-guard";
import { createClient, listClients, overview } from "@/lib/white-label/service";
import { wlContext } from "@/lib/white-label/route-ctx";

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  const p = request.nextUrl.searchParams;
  const clients = listClients(c.ctx.ws, { q: p.get("q") ?? "", tool: p.get("tool") ?? "", category: p.get("category") ?? "", city: p.get("city") ?? "", status: p.get("status") ?? "" });
  return done({ clients, overview: overview(c.ctx.ws) });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = await createClient(c.ctx.ws, c.ctx.name, c.ctx.email, r.body, appBaseUrl());
  if (!out.ok) return failure(out);
  return done({ client: out.client, emailed: out.emailed }, { status: 201 });
}, ["admin", "reseller"]);
