// GET  /api/digital-products/products — the signed-in seller's own digital products.
// POST /api/digital-products/products — create one (draft). Files are added afterwards (…/[id]/files).
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { createProduct, listProducts } from "@/lib/digital-products/store";
import { toSellerProduct } from "@/lib/digital-products/shared";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return NextResponse.json({ ok: true, products: listProducts().map(toSellerProduct) });
}

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = createProduct(r.body);
  return out.ok ? NextResponse.json({ ok: true, product: toSellerProduct(out.product) }) : failure({ error: out.error, code: "invalid", status: 400 });
}

export const GET = ownerRoute(GET_);
export const POST = ownerRoute(POST_);
