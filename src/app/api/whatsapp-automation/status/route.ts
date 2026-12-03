// WhatsApp Automation: is wacrm running?
//   GET  /api/whatsapp-automation/status  - looks, changes nothing.
//   POST /api/whatsapp-automation/status  - looks, and starts it when it is not running (on this computer). { retry: true } restarts a stuck start (admins).
// The address comes from the server's environment (WACRM_URL); the request cannot choose where the check goes.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { ownerRoute } from "@/lib/workspace-guard";
import { checkWacrm } from "@/lib/whatsapp/wacrm";
import { ensureWacrm } from "@/lib/whatsapp/supervisor";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const admin = guard(request, ["admin"]).ok;
  const s = await checkWacrm();
  return done({ state: s.up ? "up" : "down", admin }, NO_STORE);
});

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const admin = guard(request, ["admin"]).ok;
  const body = (await request.json().catch(() => null)) as { retry?: unknown } | null;
  const r = await ensureWacrm(process.env, { retry: admin && body?.retry === true });
  return done({ state: r.state, admin, ...(r.state === "failed" ? { reason: admin ? r.reason : "WhatsApp Automation is not available right now.", log: admin ? r.log : "" } : {}) }, NO_STORE);
});
