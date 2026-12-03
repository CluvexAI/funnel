// GET /api/whatsapp-automation/connection: has the caller's own workspace connected its WhatsApp account yet?
// The page asks while the person connects, so it can open the inbox the moment it is. The workspace is read from the Cluvex sign-in only.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { workspaceOf } from "@/lib/workspace";
import { sessionFromRequest } from "@/lib/auth/session";
import { whatsappConnected } from "@/lib/whatsapp/wacrm";

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const ws = workspaceOf(sessionFromRequest(request)?.user);
  try {
    return done({ connected: await whatsappConnected(ws) }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return failure({ error: err instanceof Error ? err.message : "WhatsApp Automation is not available.", code: "unavailable", status: 502 });
  }
});
