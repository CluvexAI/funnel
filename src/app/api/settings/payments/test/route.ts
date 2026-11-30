// POST /api/settings/payments/test { gateway } — checks the SAVED keys against the provider.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { testPaypal, testRazorpay, testStripe } from "@/lib/payments/gateways";
import { getGatewaySettings } from "@/lib/payments/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  let body: { gateway?: unknown } = {};
  try { body = await request.json(); } catch { /* empty */ }
  const s = getGatewaySettings();
  if (body.gateway === "razorpay") return NextResponse.json(await testRazorpay(s.razorpay));
  if (body.gateway === "stripe") return NextResponse.json(await testStripe(s.stripe.secretKey));
  if (body.gateway === "paypal") return NextResponse.json(await testPaypal(s.paypal));
  return NextResponse.json({ ok: false, message: "Unknown gateway." }, { status: 400 });
}

export const POST = ownerRoute(POST_);
