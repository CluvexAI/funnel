// GET /api/credits → the signed-in account's Build Credits balance and what buying more looks like.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { creditsFor } from "@/lib/credits/meter";
import { getPayee, listTopups } from "@/lib/credits/store";
import { CREDIT_PACKS, MAX_TOPUP, MIN_TOPUP, platformRazorpay, rupeesPerCredit } from "@/lib/credits/topup";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

async function GET_(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const ws = currentWorkspace();
  const { credits } = creditsFor(ws, "lead-finder");
  return NextResponse.json({
    ok: true,
    /** null = the agency itself, which is not metered. */
    credits,
    canBuy: credits !== null,
    online: platformRazorpay() !== null,
    packs: CREDIT_PACKS,
    min: MIN_TOPUP,
    max: MAX_TOPUP,
    rupeesPerCredit: rupeesPerCredit(),
    /** Where to send a UPI / bank payment (empty until the admin sets it). */
    payee: getPayee(),
    requests: ws ? listTopups({ ws }, 5).map((t) => ({ orderId: t.orderId, credits: t.credits, status: t.status, reference: t.reference ?? "", note: t.note ?? "", createdAt: t.createdAt })) : [],
  });
}

export const GET = ownerRoute(GET_);
