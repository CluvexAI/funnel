// PUT /api/digital-products/products/[id] — edit a product (title, price, SEO, delivery rules, publish).
// DELETE — remove it and its files. Past orders are kept.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { deleteDeliverable } from "@/lib/digital-products/files";
import { toSellerProduct } from "@/lib/digital-products/shared";
import { deleteProduct, getProduct, updateProduct } from "@/lib/digital-products/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function GET_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const p = getProduct((await ctx.params).id);
  return p ? NextResponse.json({ ok: true, product: toSellerProduct(p) }) : failure({ error: "Product not found.", code: "missing", status: 404 });
}

async function PUT_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const out = updateProduct((await ctx.params).id, r.body);
  return out.ok ? NextResponse.json({ ok: true, product: toSellerProduct(out.product) }) : failure({ error: out.error, code: out.status === 404 ? "missing" : "invalid", status: out.status });
}

async function DELETE_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const names = deleteProduct((await ctx.params).id);
  if (!names) return failure({ error: "Product not found.", code: "missing", status: 404 });
  await Promise.all(names.map((n) => deleteDeliverable(n)));
  return NextResponse.json({ ok: true });
}

export const GET = ownerRoute(GET_);
export const PUT = ownerRoute(PUT_);
export const DELETE = ownerRoute(DELETE_);
