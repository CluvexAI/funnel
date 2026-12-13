// GET /api/reselling/dashboard — the signed-in reseller's Dashboard: profile facts, trial progress, sponsor, income
// by source and this month's leaderboard. Computed from the Reselling database (lib/reselling/dashboard.ts).
// A reseller gets only their own figures; admins have no reseller record, so they get 404 unless they pass ?as=<id>.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { readReselling } from "@/lib/reselling/store";
import { buildDashboard } from "@/lib/reselling/dashboard";
import { getDemoVideo } from "@/lib/platform-demo/store";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const resellerId = g.user?.kind === "reseller" ? g.user.resellerId : g.user?.kind === "admin" ? request.nextUrl.searchParams.get("as") : null;
  if (!resellerId) return failure({ error: "This account is not linked to a reseller.", code: "not_found", status: 404 });
  const env = readReselling();
  const data = env.doc ? buildDashboard(env.doc, resellerId) : null;
  if (!data) return failure({ error: "Reseller not found.", code: "not_found", status: 404 });
  const demo = getDemoVideo();
  return NextResponse.json({ ok: true, data: { ...data, demo: demo ? { url: demo.url, name: demo.name } : null } }, { headers: noStore });
}
