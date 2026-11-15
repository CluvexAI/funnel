// POST /api/control/payments/test {gateway: "razorpay" | "stripe" | "paypal"} — checks the PLATFORM's saved or environment keys with the gateway.
// Admin only. The result is a plain message; the keys themselves are never returned.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { testPaypal, testRazorpay, testStripe } from "@/lib/payments/gateways";
import { getPlatformGateways } from "@/lib/payments/platform";

export const POST = adminRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = getPlatformGateways();
  const gateway = str(r.body.gateway);
  if (gateway === "razorpay") return done({ result: await testRazorpay(g.razorpay) });
  if (gateway === "stripe") return done({ result: await testStripe(g.stripe.secretKey) });
  if (gateway === "paypal") return done({ result: await testPaypal(g.paypal) });
  return failure({ error: "Unknown gateway.", code: "invalid", status: 400 });
});
