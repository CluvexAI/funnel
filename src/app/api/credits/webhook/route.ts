// Razorpay webhook (event "order.paid"): adds the credits even when the buyer closed the tab before the browser could confirm.
// Public by design; protected by the HMAC signature Razorpay sends. Set the URL in the Razorpay dashboard:
//   https://<your domain>/api/credits/webhook  with the secret in PLATFORM_RAZORPAY_WEBHOOK_SECRET.

import { createHmac, timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { completeTopup, getTopupOrder } from "@/lib/credits/store";
import { startingCreditsOf } from "@/lib/credits/meter";
import { platformRazorpay } from "@/lib/credits/topup";

const ok = (extra: object = {}) => NextResponse.json({ ok: true, ...extra });

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const gw = platformRazorpay();
  if (!gw?.webhookSecret) return NextResponse.json({ ok: false, error: "Not configured." }, { status: 503 });

  const raw = await request.text();
  if (raw.length > 200_000) return NextResponse.json({ ok: false }, { status: 413 });
  const sent = request.headers.get("x-razorpay-signature") ?? "";
  const expected = createHmac("sha256", gw.webhookSecret).update(raw).digest("hex");
  if (sent.length !== expected.length || !timingSafeEqual(Buffer.from(sent), Buffer.from(expected))) return NextResponse.json({ ok: false, error: "Bad signature." }, { status: 401 });

  let event: { event?: string; payload?: { order?: { entity?: { id?: string; amount_paid?: number } }; payment?: { entity?: { id?: string } } } };
  try { event = JSON.parse(raw); } catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  if (event.event !== "order.paid") return ok({ ignored: true }); // acknowledge everything else so Razorpay stops retrying

  const orderId = event.payload?.order?.entity?.id ?? "";
  const order = getTopupOrder(orderId);
  if (!order) return ok({ ignored: true }); // some other purchase on the same Razorpay account
  if ((event.payload?.order?.entity?.amount_paid ?? 0) < order.amountMinor) return ok({ ignored: true });
  const done = completeTopup(orderId, event.payload?.payment?.entity?.id ?? "webhook", startingCreditsOf(order.ws));
  return ok(done.ok ? { credited: !done.already } : {});
}
