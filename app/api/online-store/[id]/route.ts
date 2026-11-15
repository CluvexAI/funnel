// DELETE /api/online-store/[id] — delete one of the account's Online Stores for good: the shop, its products and orders. A store has no
// Bin (that belongs to Client Portals), so the screen asks for confirmation first.

import { NextResponse, connection } from "next/server";
import type { NextRequest } from "next/server";
import { currentActor } from "@/lib/auth/actor";
import { failure } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { runLifecycleAction } from "@/lib/client-portals/lifecycle";
import { getPortalsDb } from "@/lib/client-portals/store";
import { ownerRoute } from "@/lib/workspace-guard";

async function DELETE_(request: NextRequest, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  await connection();
  const g = guard(request, ["admin", "reseller"]);
  if (!g.ok) return failure({ error: g.error, code: "forbidden", status: g.status });
  const actor = await currentActor();
  const { id } = await ctx.params;
  const portal = getPortalsDb().portals.find((p) => p.id === id);
  // Only this account's own Online Stores: a Client Portal, or someone else's store, is "not found" here.
  if (!portal || portal.storeOnly !== true || portal.agencyId !== actor.agencyId) return failure({ error: "Store not found.", code: "missing", status: 404 });
  // "Delete forever" only works on a portal that is already in the Bin, so move it there first and then purge it.
  const now = Date.now();
  const moved = runLifecycleAction("delete", id, actor.userId, now);
  if (!moved.ok) return failure({ error: moved.error, code: "invalid", status: 400 });
  const r = runLifecycleAction("purge", id, actor.userId, now);
  return r.ok ? NextResponse.json({ ok: true }) : failure({ error: r.error, code: "invalid", status: 400 });
}

export const DELETE = ownerRoute(DELETE_);
