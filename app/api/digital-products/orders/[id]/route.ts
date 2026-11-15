// POST /api/digital-products/orders/[id] — { action: "refund" } revokes the buyer's access (refund the money in the gateway itself);
// { action: "resend" } emails the buyer their download link again.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { sendDeliveryEmail } from "@/lib/digital-products/delivery-email";
import { toSellerOrder } from "@/lib/digital-products/shared";
import { getOrder, getProduct, markRefunded } from "@/lib/digital-products/store";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function POST_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const id = (await ctx.params).id;
  const order = getOrder(id);
  if (!order) return failure({ error: "Order not found.", code: "missing", status: 404 });
  if (r.body.action === "refund") {
    if (order.status !== "paid") return failure({ error: "Only a paid order can be marked refunded.", code: "invalid", status: 400 });
    const o = markRefunded(id);
    return NextResponse.json({ ok: true, order: o ? toSellerOrder(o) : null });
  }
  if (r.body.action === "resend") {
    const product = getProduct(order.productId);
    if (order.status !== "paid" || !product) return failure({ error: "Only a paid order can be resent.", code: "invalid", status: 400 });
    const sent = await sendDeliveryEmail(order, product, request.nextUrl.origin);
    return sent.ok ? NextResponse.json({ ok: true }) : failure({ error: sent.error, code: "email", status: 502 });
  }
  return failure({ error: "Unknown action.", code: "invalid", status: 400 });
}

export const POST = ownerRoute(POST_);
