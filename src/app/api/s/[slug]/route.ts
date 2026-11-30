// Public: GET /api/s/<slug> — a published store and its live products (what a visitor may see). Runs inside the workspace that owns the address.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { toPublicProduct, toPublicStore } from "@/lib/digital-products/shared";
import { getStoreBySlug, soldCounts, storeProducts } from "@/lib/digital-products/store";
import { publicRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ slug: string }> };

async function GET_(_request: NextRequest, { params }: Ctx): Promise<Response> {
  await connection();
  const store = getStoreBySlug((await params).slug);
  if (!store || !store.published) return NextResponse.json({ ok: false, error: "This store isn't available." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  const sold = soldCounts();
  return NextResponse.json({ ok: true, store: toPublicStore(store), products: storeProducts(store.id).map((p) => toPublicProduct(p, sold.get(p.id) ?? 0)) }, { headers: { "Cache-Control": "no-store" } });
}

const owning = async (_request: unknown, ctx: Ctx) => { const { slug } = await ctx.params; return () => getStoreBySlug(slug); };
export const GET = publicRoute(owning, GET_);
