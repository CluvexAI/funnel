// GET /api/digital-products/store/[id]/payments — how this store takes payments: its own gateway accounts (keys are never returned).
// PUT — a gateway save, or { disconnect }, changes the store's own keys.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { getStoreById, getStorePayments, saveStorePayments } from "@/lib/digital-products/store";
import { availableGateways, sanitizeGatewayPatch, viewOf } from "@/lib/payments/shared";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

function answer(id: string): Response {
  const sp = getStorePayments(id);
  if (!sp) return failure({ error: "Store not found.", code: "missing", status: 404 });
  // available = what buyers of this store can use right now.
  return NextResponse.json({ ok: true, settings: viewOf(sp.settings), available: [...availableGateways(sp.settings), ...(getStoreById(id)?.upiId ? ["upi" as const] : [])] });
}

async function GET_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return answer((await ctx.params).id);
}

async function PUT_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const id = (await ctx.params).id;
  const body = r.body && typeof r.body === "object" ? r.body : {};
  const c = sanitizeGatewayPatch(body);
  if (c.error) return failure({ error: c.error, code: "invalid", status: 400 });
  const out = saveStorePayments(id, c.disconnect ? { disconnect: c.disconnect } : { patch: c.patch });
  if (!out.ok) return failure({ error: out.error, code: "missing", status: out.status });
  return answer(id);
}

export const GET = ownerRoute(GET_);
export const PUT = ownerRoute(PUT_);
