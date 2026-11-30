// Control Center — subscription payments to the platform (admin accounts only).
//   GET   -> {orders, totals}: every reseller-membership and portal-subscription order, newest first
//   POST {action: "mark-paid", id, note}   an admin confirmed a UPI / bank payment, or an offline payment, and activates the subscription
//        {action: "reapply", id}           re-run the activation of a paid order that could not be applied
//        {action: "cancel", id, note}      cancel an order that is still waiting
// Every action is written to the audit log with who did it and why.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { cancelOrder, listOrders, markOrderPaidByAdmin, reapplyOrder } from "@/lib/payments/subscriptions";

export const GET = adminRoute(async () => {
  await connection();
  const orders = listOrders(500);
  const paid = orders.filter((o) => o.status === "paid");
  return done({
    orders,
    totals: { paidCount: paid.length, paidMinor: paid.reduce((n, o) => n + o.amountMinor, 0), waiting: orders.filter((o) => o.status === "pending_review").length, notApplied: paid.filter((o) => !o.appliedAt).length },
  }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = str(r.body.id);
  const note = str(r.body.note).slice(0, 300);
  switch (str(r.body.action)) {
    case "mark-paid": {
      if (!note) return failure({ error: "Say why (for example the bank reference you checked).", code: "invalid", status: 400 });
      const out = markOrderPaidByAdmin(id, actor, note);
      return out.ok ? done({ order: out.order, already: out.already }) : failure({ error: out.error, code: "refused", status: out.status });
    }
    case "reapply": {
      const out = reapplyOrder(id, actor);
      return out.ok ? done({ order: out.order }) : failure({ error: out.error, code: "refused", status: out.status });
    }
    case "cancel": {
      const out = cancelOrder(id, actor, note);
      return out ? done({ order: out }) : failure({ error: "Only an order that is still waiting can be cancelled.", code: "refused", status: 409 });
    }
    default:
      return failure({ error: "Unknown action.", code: "action", status: 400 });
  }
});
