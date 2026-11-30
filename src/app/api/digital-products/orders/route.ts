// GET /api/digital-products/orders — the seller's orders (newest first). Pending ones are payments not completed yet.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { toSellerOrder } from "@/lib/digital-products/shared";
import { listOrders } from "@/lib/digital-products/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  return NextResponse.json({ ok: true, orders: listOrders().map(toSellerOrder) });
}

export const GET = ownerRoute(GET_);
