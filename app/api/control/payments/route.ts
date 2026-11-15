// Control Center — the PLATFORM's payment accounts (admin accounts only). These take the reseller membership, client-portal subscriptions
// and Build Credits. They are not a reseller's gateways and nothing a reseller can reach reads or writes them.
//   GET   -> {view}: masked gateways, where each key comes from (environment or saved), webhook status and paths, the membership price
//   POST {razorpay?, stripe?, paypal?, defaultGateway?, disconnect?}  save keys (a blank secret keeps the saved one; secrets are encrypted)
//        {membership: {amountInr, termMonths}}                          the membership price and term
// Secrets are never returned. Every change is written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { recordAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { platformView, saveMembershipPricing, savePlatformGateways } from "@/lib/payments/platform";
import { sanitizeGatewayPatch } from "@/lib/payments/shared";

const secretText = (v: unknown): string => (typeof v === "string" ? v.trim().slice(0, 200) : "");

export const GET = adminRoute(async () => {
  await connection();
  return done({ view: platformView() }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const b = r.body;
  const audit = (reason: string, details: Record<string, unknown> = {}) =>
    recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "payments.platform", targetType: "platform", targetId: "payments", reason, details });

  if (b.membership && typeof b.membership === "object") {
    const m = b.membership as Record<string, unknown>;
    const out = saveMembershipPricing({ amountInr: m.amountInr, termMonths: m.termMonths });
    if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
    audit("Updated the membership price and term", { amountInr: m.amountInr ?? null, termMonths: m.termMonths ?? null });
    return done({ view: platformView() });
  }

  const { patch, disconnect, error } = sanitizeGatewayPatch(b);
  if (error) return failure({ error, code: "invalid", status: 400 });
  if (disconnect) {
    savePlatformGateways({ disconnect });
    audit(`Disconnected the platform ${disconnect} account`, { gateway: disconnect });
    return done({ view: platformView() });
  }

  // Webhook signing secrets are not part of the reseller gateway shape, so they are read here.
  const rz = b.razorpay && typeof b.razorpay === "object" ? (b.razorpay as Record<string, unknown>) : {};
  const st = b.stripe && typeof b.stripe === "object" ? (b.stripe as Record<string, unknown>) : {};
  savePlatformGateways({
    razorpay: patch.razorpay || rz.webhookSecret ? { ...(patch.razorpay ?? {}), webhookSecret: secretText(rz.webhookSecret) } : undefined,
    stripe: patch.stripe || st.webhookSecret ? { ...(patch.stripe ?? {}), webhookSecret: secretText(st.webhookSecret) } : undefined,
    paypal: patch.paypal,
    defaultGateway: patch.defaultGateway,
  });
  // Log which gateways changed, never the values.
  audit("Updated the platform payment gateways", { changed: [patch.razorpay || rz.webhookSecret ? "razorpay" : "", patch.stripe || st.webhookSecret ? "stripe" : "", patch.paypal ? "paypal" : "", patch.defaultGateway ? "default" : ""].filter(Boolean) });
  return done({ view: platformView() });
});
