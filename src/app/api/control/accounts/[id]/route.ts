// One reseller account: GET the detail panel; POST an action {action, reason?, ...}. Every action is written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { refreshAuthDb } from "@/lib/auth/store";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { getPresets, resolveAccess, TOOLS, updateRecord } from "@/lib/admin/access";
import { listAudit, recordAudit } from "@/lib/admin/audit";
import { adminRoute } from "@/lib/admin/route";
import { extendTrial, getAccount, holdAccount, markPaid, releaseAccount, resendInvite, resetSignIn, userOfReseller, type Actor } from "@/lib/admin/workspaces";
import { runResellerTransfers } from "@/lib/reselling/transfer";
import { adjust, balanceOf, ledgerOf } from "@/lib/credits/store";
import { usageSummary } from "@/lib/workspace-quota";

type Ctx = { params: Promise<{ id: string }> };

export const GET = adminRoute(async (_request: NextRequest, _actor: Actor, ctx: Ctx) => {
  await connection();
  try {
    await refreshAuthDb(); // show the trial / paid dates as stored, not this instance's start-up copy
    const { id } = await ctx.params;
    const account = getAccount(id);
    if (!account) return failure({ error: "Account not found.", code: "missing", status: 404 });
    const access = resolveAccess(id, account.accountState);
    return done({
      account, access, tools: TOOLS, presets: getPresets(), usage: usageSummary(id),
      credits: { balance: balanceOf(id, access.startingCredits), ledger: ledgerOf(id, 50) },
      activity: listAudit({ target: id, limit: 50 }),
    });
  } catch (e) {
    // Always answer with JSON, so the panel shows the real reason instead of "Could not reach the server".
    console.error("[control] account detail failed:", e);
    return failure({ error: `Could not load this account: ${e instanceof Error ? e.message : "unexpected error"}`, code: "server", status: 500 });
  }
});

async function handlePost(request: NextRequest, actor: Actor, ctx: Ctx): Promise<Response> {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  await refreshAuthDb(); // see changes made on another server instance (trial extended, password reset)
  const { id } = await ctx.params;
  const reason = str(r.body.reason).trim();
  const action = str(r.body.action);
  const num = (v: unknown) => (typeof v === "number" ? v : Number(v));
  const reply = (out: { ok: true; account: unknown } | { ok: false; status: number; error: string }) =>
    out.ok ? done({ account: out.account }) : failure({ error: out.error, code: "refused", status: out.status });

  switch (action) {
    case "pause": return reply(await holdAccount(id, "paused", reason, actor));
    case "block": return reply(await holdAccount(id, "blocked", reason, actor));
    case "release": return reply(await releaseAccount(id, reason, actor));
    case "extend-trial": return reply(extendTrial(id, num(r.body.days), reason, actor));
    case "mark-paid": return reply(markPaid(id, num(r.body.days) || 365, reason, actor));
    case "reset-signin": return reply(resetSignIn(id, reason, actor));
    case "resend-invite": return reply(await resendInvite(id, actor));
    case "set-access": {
      const u = userOfReseller(id);
      if (!u) return failure({ error: "Account not found.", code: "missing", status: 404 });
      const rec = updateRecord(id, { preset: r.body.preset === "active" ? "active" : r.body.preset === "trial" ? "trial" : undefined, tools: r.body.tools as Record<string, boolean> | undefined, quotas: r.body.quotas as never }, u.accountState);
      recordAudit({ actorId: actor.id, actorEmail: actor.email, action: "access.update", targetType: "reseller", targetId: id, reason: reason || "Access changed", details: { preset: rec.preset, tools: r.body.tools, quotas: r.body.quotas } });
      return done({ access: resolveAccess(id, u.accountState) });
    }
    case "grant-credits":
    case "adjust-credits": {
      const u = userOfReseller(id);
      if (!u) return failure({ error: "Account not found.", code: "missing", status: 404 });
      const amount = num(r.body.amount);
      const out = adjust(id, action === "grant-credits" ? Math.abs(amount) : amount, reason, actor.id, action === "grant-credits" ? "grant" : "adjustment", resolveAccess(id, u.accountState).startingCredits);
      if (!out.ok) return failure({ error: out.error, code: "refused", status: 400 });
      recordAudit({ actorId: actor.id, actorEmail: actor.email, action: action === "grant-credits" ? "credits.grant" : "credits.adjust", targetType: "reseller", targetId: id, reason, details: { amount, balanceAfter: out.balanceAfter } });
      return done({ balance: out.balanceAfter });
    }
    default:
      return failure({ error: "Unknown action.", code: "action", status: 400 });
  }
}

export const POST = adminRoute(async (request: NextRequest, actor: Actor, ctx: Ctx) => {
  try {
    const res = await handlePost(request, actor, ctx);
    // A block / suspend (or an extend that did not happen) can leave an account stopped: hand its leads and clients to the host right away.
    try { runResellerTransfers(); } catch (e) { console.error("[transfer] after account action failed:", e); }
    return res;
  } catch (e) {
    // Always answer with JSON, so the admin sees the real reason instead of a blank 500.
    console.error("[control] account action failed:", e);
    return failure({ error: `The action failed on the server: ${e instanceof Error ? e.message : "unexpected error"}`, code: "server", status: 500 });
  }
});
