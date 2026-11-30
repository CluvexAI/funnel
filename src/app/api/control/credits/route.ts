import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { recordAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import { listAccounts, type Actor } from "@/lib/admin/workspaces";
import { getPortalsDb } from "@/lib/client-portals/store";
import { allPrices, completeTopup, getPayee, getTopupOrder, ledgerOf, listTopups, priceHistory, rejectTopup, setPayee, setPrice } from "@/lib/credits/store";
import { startingCreditsOf } from "@/lib/credits/meter";

export const GET = adminRoute(async () => {
  await connection();
  const accounts = listAccounts().map((a) => ({ resellerId: a.resellerId, name: a.name, email: a.email, credits: a.credits, preset: a.preset }));
  return done({ accounts, company: getPortalsDb().creditBalance, prices: allPrices(), priceHistory: priceHistory().slice(0, 50), ledger: ledgerOf(undefined, 300), payee: getPayee(), requests: listTopups({}, 100).filter((t) => t.method === "manual") });
});

// {action: "set-price", price: <action>, credits}. Grants and adjustments are made from an account's own Credits tab.
export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const which = str(r.body.action);
  if (which === "set-payee") {
    const next = setPayee({ upiId: str(r.body.upiId), name: str(r.body.name), bank: str(r.body.bank) });
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "credits.payee", targetType: "settings", targetId: "payee", reason: "Payment details changed", details: { upiId: next.upiId } });
    return done({ payee: next });
  }
  if (which === "approve-topup" || which === "reject-topup") {
    const order = getTopupOrder(str(r.body.orderId));
    if (!order || order.method !== "manual" || order.status !== "pending_review") return failure({ error: "That request is no longer waiting.", code: "state", status: 409 });
    if (which === "reject-topup") {
      rejectTopup(order.orderId, str(r.body.reason));
      recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "credits.topup.reject", targetType: "reseller", targetId: order.ws, reason: str(r.body.reason) || "Declined", details: { orderId: order.orderId, credits: order.credits } });
      return done({});
    }
    const paid = completeTopup(order.orderId, `manual:${order.reference ?? ""}`, startingCreditsOf(order.ws));
    if (!paid.ok) return failure({ error: paid.error, code: "state", status: 409 });
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "credits.topup.approve", targetType: "reseller", targetId: order.ws, reason: `Approved ${order.credits} credits (ref ${order.reference})`, details: { orderId: order.orderId, credits: order.credits } });
    return done({ balance: paid.balanceAfter });
  }
  if (which !== "set-price") return failure({ error: "Unknown action.", code: "action", status: 400 });
  const action = str(r.body.price);
  const credits = Number(r.body.credits);
  if (!setPrice(action, credits)) return failure({ error: "Enter a whole number of credits (0 or more).", code: "invalid", status: 400 });
  recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "credits.price", targetType: "price", targetId: action, reason: str(r.body.reason) || "Price changed", details: { credits } });
  return done({ prices: allPrices() });
});
