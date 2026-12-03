// POST /api/whatsapp-automation/session { create?: boolean, name?: string }: signs the caller's workspace in to WhatsApp Automation (wacrm), creating its own empty account on the
// first visit, and returns the one-time sign-in address the page opens in its frame. The workspace is read from the Cluvex sign-in, never
// from the request, so the frame always opens as THIS account and no other. Each call issues a fresh single-use link.
// A new workspace has no account: without { create: true } nothing is made and the answer is { needsAccount: true }, so the person creates their own.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { workspaceOf } from "@/lib/workspace";
import { sessionFromRequest } from "@/lib/auth/session";
import { wacrmEntryFor } from "@/lib/whatsapp/wacrm";

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const ws = workspaceOf(sessionFromRequest(request)?.user);
  const body = (await request.json().catch(() => null)) as { create?: unknown; name?: unknown } | null;
  try {
    const e = await wacrmEntryFor(ws, process.env, fetch, { create: body?.create === true, name: typeof body?.name === "string" ? body.name : "" });
    if (e.needsAccount) return done({ needsAccount: true }, { headers: { "Cache-Control": "no-store" } });
    return done({ href: e.href, created: e.created, connected: e.connected }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return failure({ error: err instanceof Error ? err.message : "WhatsApp Automation is not available.", code: "unavailable", status: 502 });
  }
});
