// POST /api/digital-products/store/[id]/payments/test { gateway } — checks the keys saved for THIS store against the provider.
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { getStorePayments } from "@/lib/digital-products/store";
import { testPaypal, testRazorpay, testStripe } from "@/lib/payments/gateways";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

async function POST_(request: NextRequest, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const sp = getStorePayments((await ctx.params).id);
  if (!sp) return failure({ error: "Store not found.", code: "missing", status: 404 });
  const gateway = (r.body as { gateway?: unknown } | null)?.gateway;
  const s = sp.settings;
  if (gateway === "razorpay") return NextResponse.json(await testRazorpay(s.razorpay));
  if (gateway === "stripe") return NextResponse.json(await testStripe(s.stripe.secretKey));
  if (gateway === "paypal") return NextResponse.json(await testPaypal(s.paypal));
  return NextResponse.json({ ok: false, message: "Unknown gateway." }, { status: 400 });
}

export const POST = ownerRoute(POST_);
