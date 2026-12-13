// POST /api/reselling/resellers — appoint a new reseller.
// A Partner (signed-in reseller) can appoint resellers directly under themselves (or their downline);
// the server enforces sponsor placement, trial status, and default plan terms.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { appointReseller, networkOf, type AppointActor } from "@/lib/reselling/store";
import { toolsBlockedReason } from "@/lib/workspace-guard";

const noStore = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const origin = request.headers.get("origin");
  if (origin) {
    let same = false;
    try { same = new URL(origin).host === request.headers.get("host"); } catch { /* malformed */ }
    if (!same) return failure({ error: "Cross-site requests aren't allowed here.", code: "cross_site", status: 403 });
  }

  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  if (g.user?.kind === "reseller") {
    if (g.user.clientOf) return failure({ error: "You don't have access to this.", code: "forbidden", status: 403 });
    const blocked = toolsBlockedReason(g.user);
    if (blocked) return failure({ error: blocked, code: "forbidden", status: 403 });
  }

  const parsed = await readJson(request);
  if ("blocked" in parsed) return parsed.blocked;

  const actor: AppointActor = g.user?.kind === "reseller"
    ? { kind: "reseller", resellerId: g.user.resellerId! }
    : { kind: "admin" };

  const out = appointReseller(
    { name: parsed.body.name, contact: parsed.body.contact, sponsorId: parsed.body.sponsorId },
    actor,
  );
  if (!out.ok) return failure({ error: out.error, code: "invalid", status: out.status });

  const view = actor.kind === "reseller" ? networkOf(out.doc, actor.resellerId) : out.doc;
  return NextResponse.json(
    { ok: true, reseller: out.reseller, rev: out.rev, value: JSON.stringify(view) },
    { headers: noStore },
  );
}
