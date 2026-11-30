// Admin actions on one reseller's KYC: {action: "approve" | "reject" | "needs_info" | "reveal" | "erase"}.
// "approve" needs panChecked + bankChecked (no verification provider is connected, so a person confirms both).
// "reveal" returns the full PAN / account number for a payout and is written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { eraseKyc, getKyc, maskedView, reviewKyc, revealKyc } from "@/lib/kyc/store";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest, ctx: { params: Promise<{ resellerId: string }> }): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const { resellerId } = await ctx.params;
  const actor = g.user?.id ?? "legacy";
  const action = r.body.action;

  if (action === "reveal") {
    const out = revealKyc(resellerId, actor);
    return out ? NextResponse.json({ ok: true, ...out }, { headers: noStore }) : failure({ error: "Only approved KYC can be revealed.", code: "not_approved", status: 409 });
  }
  if (action === "erase") {
    return (await eraseKyc(resellerId, actor)) ? NextResponse.json({ ok: true }, { headers: noStore }) : failure({ error: "No KYC record to erase.", code: "missing", status: 404 });
  }
  if (action === "approve" || action === "reject" || action === "needs_info") {
    const out = reviewKyc(resellerId, { action, note: typeof r.body.note === "string" ? r.body.note : "", panChecked: r.body.panChecked === true, bankChecked: r.body.bankChecked === true }, actor);
    if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
    const rec = getKyc(resellerId);
    return NextResponse.json({ ok: true, record: rec ? maskedView(rec) : null }, { headers: noStore });
  }
  return failure({ error: "Unknown action.", code: "action", status: 400 });
}
