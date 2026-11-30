// GET/PUT /api/settings/payments — gateway connections (Razorpay + Stripe). Secrets are write-only:
// the response only ever carries a masked hint, never the secret itself.
import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { sanitizeGatewayPatch, viewOf } from "@/lib/payments/shared";
import { disconnectGateway, getGatewaySettings, paymentTotals, saveGatewaySettings } from "@/lib/payments/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(): Promise<Response> {
  await connection();
  return NextResponse.json({ ok: true, settings: viewOf(getGatewaySettings()), totals: paymentTotals() });
}

async function PUT_(request: NextRequest): Promise<Response> {
  await connection();
  let body: unknown = {};
  try { body = await request.json(); } catch { /* empty */ }
  const r = sanitizeGatewayPatch(body);
  if (r.error) return NextResponse.json({ ok: false, error: r.error }, { status: 400 });
  const next = r.disconnect ? disconnectGateway(r.disconnect) : saveGatewaySettings(r.patch);
  return NextResponse.json({ ok: true, settings: viewOf(next) });
}

export const GET = ownerRoute(GET_);
export const PUT = ownerRoute(PUT_);
