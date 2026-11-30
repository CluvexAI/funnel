// GET  /api/digital-products/store — the seller's stores (each with its product count) and which payment methods work.
// POST /api/digital-products/store — create a store (needs a name). Change one with PUT /api/digital-products/store/[id].
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { createStore, listProducts, listStores } from "@/lib/digital-products/store";
import { availableGateways } from "@/lib/payments/shared";
import { getGatewaySettings } from "@/lib/payments/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const products = listProducts();
  const stores = listStores().map((s) => ({ ...s, productCount: products.filter((p) => p.storeId === s.id).length }));
  return NextResponse.json({ ok: true, stores, gateways: availableGateways(getGatewaySettings()) });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = createStore(r.body);
  return out.ok ? NextResponse.json({ ok: true, store: out.store }) : failure({ error: out.error, code: "invalid", status: 400 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
