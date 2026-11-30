import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { getClient, updateClient } from "@/lib/white-label/service";
import { wlContext } from "@/lib/white-label/route-ctx";

type Ctx = { params: Promise<{ id: string }> };

export const GET = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  const client = getClient(c.ctx.ws, (await params).id);
  return client ? done({ client }) : failure({ error: "Client not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);

export const PATCH = ownerRoute(async (request: NextRequest, { params }: Ctx) => {
  await connection();
  const c = wlContext(request);
  if (!c.ok) return c.response;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const out = updateClient(c.ctx.ws, c.ctx.email, (await params).id, r.body);
  return out.ok ? done({ client: out.client }) : failure(out);
}, ["admin", "reseller"]);
