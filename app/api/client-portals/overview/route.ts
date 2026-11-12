// GET/PATCH /api/client-portals/overview — console-wide data for the Billing &
// Credits, Notifications and Audit tabs: balance, ledger, pricing and the recent
// logs. PATCH performs the admin-only credit adjustment (§8).

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { jsonError, readJsonBody } from "@/lib/client-portals/api-helpers";
import { listAudit } from "@/lib/client-portals/audit";
import { adjustCredits } from "@/lib/client-portals/billing";
import { getPortalsDb, mutatePortalsDb, activePricing } from "@/lib/client-portals/store";
import { currentAgencyId, currentUserId } from "@/lib/client-portals/user";

export async function GET(): Promise<Response> {
  await connection();
  const db = getPortalsDb();
  const now = Date.now();
  return NextResponse.json({
    ok: true,
    creditBalance: db.creditBalance,
    pricing: activePricing(db, now),
    ledger: [...db.creditLedger].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
    notifications: [...db.notifications].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
    audit: listAudit(db, null, 100),
    snapshots: {
      mine: db.snapshots.filter((s) => s.type === "mine").length,
      imported: db.snapshots.filter((s) => s.type === "imported").length,
    },
  });
}

interface AdjustBody {
  amount?: number;
  credit?: boolean;
  reason?: string;
}

export async function PATCH(request: NextRequest): Promise<Response> {
  const actorAgencyId = await currentAgencyId();
  const actorUserId = await currentUserId();
  await connection();
  const body = await readJsonBody<AdjustBody>(request);
  if (!body.ok) return body.response;
  const amount = Math.abs(Math.trunc(Number(body.body.amount ?? 0)));
  if (!Number.isFinite(amount) || amount <= 0) return jsonError("Enter a positive credit amount.", "bad_request", 400);

  let result!: ReturnType<typeof adjustCredits>;
  mutatePortalsDb((db) => {
    result = adjustCredits(db, {
      agencyId: actorAgencyId,
      amount,
      credit: Boolean(body.ok && body.body.credit),
      actorId: actorUserId,
      reason: String(body.ok ? body.body.reason ?? "admin adjustment" : "admin adjustment"),
      now: Date.now(),
    });
  });
  if (!result.ok) return jsonError(result.error, "adjust_failed", 400);
  return NextResponse.json({ ok: true, balanceAfter: result.entry.balanceAfter });
}
