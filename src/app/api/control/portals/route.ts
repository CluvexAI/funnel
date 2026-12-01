import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { listAllPortals, portalAction, portalBillingAction } from "@/lib/admin/oversight";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";

export const GET = adminRoute(async (request: NextRequest) => {
  await connection();
  return done({ portals: listAllPortals(request.nextUrl.searchParams.get("reseller") ?? undefined) });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  // Payment: a portal blocks itself when its grace days or paid year run out unpaid; these lift it, give it more days, block it, or mark it paid.
  if (["extend", "unblock", "block", "mark-paid"].includes(action)) {
    const days = r.body.days === undefined || r.body.days === null || r.body.days === "" ? 7 : Number(r.body.days);
    const out = portalBillingAction(str(r.body.id), action as "extend", days, actor, str(r.body.reason));
    return out.ok ? done({}) : failure({ error: out.error, code: "refused", status: out.status });
  }
  if (!["pause", "resume", "archive", "restore"].includes(action)) return failure({ error: "Unknown action.", code: "action", status: 400 });
  const out = portalAction(str(r.body.id), action as "pause", actor, str(r.body.reason));
  return out.ok ? done({}) : failure({ error: out.error, code: "refused", status: out.status });
});
