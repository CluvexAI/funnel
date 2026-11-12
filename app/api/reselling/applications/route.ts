import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { listApplications } from "@/lib/signups/store";

// Admin only: applications hold names, phone numbers and emails.
export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const apps = listApplications().map(({ ipHash, ...rest }) => { void ipHash; return rest; });
  return NextResponse.json({ ok: true, applications: apps }, { headers: { "Cache-Control": "no-store" } });
}
