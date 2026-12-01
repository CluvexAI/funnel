// Control Center → White Label clients (admin only).
//   GET  → every white-label client of every reseller, with its status and the date its access ends
//   POST { id, action: "extend" | "unblock" | "block" | "mark-paid", days?, reason }
// A client blocks itself when its trial or paid year ends and the reseller has not paid; this is where an admin unblocks it, gives it more days
// (a trial extended after it ended) or switches it off. Every action is written to the audit log.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { getAccount, type Actor } from "@/lib/admin/workspaces";
import { adminClientAction, adminListClients, type AdminClientAction } from "@/lib/white-label/service";

const ACTIONS: AdminClientAction[] = ["extend", "unblock", "block", "mark-paid"];

export const GET = adminRoute(async () => {
  await connection();
  const clients = adminListClients().map((c) => ({ ...c, resellerName: getAccount(c.resellerWs)?.name ?? c.resellerWs }));
  return done({ clients }, { headers: { "Cache-Control": "no-store" } });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action) as AdminClientAction;
  if (!ACTIONS.includes(action)) return failure({ error: "Unknown action.", code: "action", status: 400 });
  const out = adminClientAction(str(r.body.id), action, { days: r.body.days, reason: r.body.reason }, actor);
  return out.ok ? done({ client: out.client }) : failure(out);
});
