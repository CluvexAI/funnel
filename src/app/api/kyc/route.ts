// Reseller payout KYC (PAN + bank account). A reseller sees and submits their own; an admin lists all (masked).
// Full PAN / account numbers are never returned here: see the admin-only "reveal" action in /api/kyc/<resellerId>.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { clientIp, failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { getKyc, listKyc, maskedView, submitKyc, type KycStatus } from "@/lib/kyc/store";

const noStore = { "Cache-Control": "no-store" };
const STATUSES = new Set(["submitted", "approved", "rejected", "needs_info"]);

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  if (g.user?.kind === "reseller") {
    const own = g.user.resellerId ? getKyc(g.user.resellerId) : undefined;
    return NextResponse.json({ ok: true, record: own ? maskedView(own) : null }, { headers: noStore });
  }
  const status = request.nextUrl.searchParams.get("status") ?? "";
  return NextResponse.json({ ok: true, records: listKyc(STATUSES.has(status) ? (status as KycStatus) : undefined).map(maskedView) }, { headers: noStore });
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  // Resellers file for themselves only; an admin may file on a reseller's behalf.
  const resellerId = g.user?.kind === "reseller" ? g.user.resellerId : typeof r.body.resellerId === "string" ? r.body.resellerId : null;
  if (!resellerId) return failure({ error: "This account isn't linked to a reseller.", code: "invalid", status: 400 });
  const out = submitKyc(resellerId, r.body as never, { ip: clientIp(request) });
  return out.ok ? NextResponse.json({ ok: true, record: maskedView(out.record) }, { headers: noStore }) : failure({ error: out.error, code: "invalid", status: 400 });
}
