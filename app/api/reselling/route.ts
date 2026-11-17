// Reselling Program database, stored in InsForge (`app_documents`, key "reselling"), same protocol as /api/sync/<name>:
//   GET [?rev=N]            -> {rev, value}  (value = the database as JSON text; or {unchanged:true})
//   PUT {value, baseRev}    -> {rev}, or 409 {rev, value} when the caller's copy is stale
//
// Access: admins read and write everything. A reseller account reads only its own network (itself and its downline,
// their clients and the sales they appear in) and cannot write. Until the first admin exists the guard is open
// (see lib/auth/session.ts).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { networkOf, readReselling, writeReselling } from "@/lib/reselling/store";

const noStore = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  // A white-label client (Tool Library) is not in the Reselling Program.
  if (g.user?.kind === "reseller" && g.user.clientOf) return failure({ error: "You don't have access to this.", code: "forbidden", status: 403 });
  const env = readReselling();
  const known = request.nextUrl.searchParams.get("rev");
  if (known !== null && Number(known) === env.rev) return NextResponse.json({ ok: true, unchanged: true, rev: env.rev }, { headers: noStore });

  if (env.doc && g.user?.kind === "reseller") {
    if (!g.user.resellerId) return failure({ error: "This account is not linked to a reseller.", code: "forbidden", status: 403 });
    return NextResponse.json({ ok: true, rev: env.rev, value: JSON.stringify(networkOf(env.doc, g.user.resellerId)), readOnly: true }, { headers: noStore });
  }
  return NextResponse.json({ ok: true, rev: env.rev, value: env.doc ? JSON.stringify(env.doc) : null }, { headers: noStore });
}

export async function PUT(request: NextRequest): Promise<Response> {
  await connection();
  const g = guard(request, ["admin"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const origin = request.headers.get("origin");
  if (origin) {
    let same = false;
    try { same = new URL(origin).host === request.headers.get("host"); } catch { /* malformed */ }
    if (!same) return failure({ error: "Cross-site requests aren't allowed here.", code: "cross_site", status: 403 });
  }
  let body: { value?: unknown; baseRev?: unknown };
  try { body = await request.json(); } catch { return failure({ error: "Invalid JSON.", code: "invalid", status: 400 }); }
  const out = writeReselling(body.value, typeof body.baseRev === "number" ? body.baseRev : null);
  if (out.ok) return NextResponse.json({ ok: true, rev: out.rev }, { headers: noStore });
  if (out.reason === "conflict") return NextResponse.json({ ok: false, code: "conflict", rev: out.rev, value: out.doc ? JSON.stringify(out.doc) : null }, { status: 409, headers: noStore });
  return failure({ error: out.error, code: "invalid", status: 400 });
}
