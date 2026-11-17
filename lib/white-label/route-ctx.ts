// What every Tool Library owner route needs first: the signed-in reseller's workspace (from the session, never the request), and the
// add-on switch. A white-label client account can never manage clients (a client can't resell).

import type { NextRequest } from "next/server";
import { failure } from "@/lib/auth/http";
import { sessionFromRequest } from "@/lib/auth/session";
import { toolLibraryEnabled } from "./service";

export interface WlCtx { ws: string; name: string; email: string }

export function wlContext(request: NextRequest, opts: { allowLocked?: boolean } = {}): { ok: true; ctx: WlCtx; enabled: boolean } | { ok: false; response: Response } {
  const s = sessionFromRequest(request);
  const u = s?.user;
  if (!u || u.kind !== "reseller" || !u.resellerId || u.clientOf) return { ok: false, response: failure({ error: "You don't have access to this.", code: "forbidden", status: 403 }) };
  const enabled = toolLibraryEnabled(u.resellerId, u.accountState);
  if (!enabled && !opts.allowLocked) return { ok: false, response: failure({ error: "Tool Library is on the ₹59K plan. Ask support to switch it on.", code: "locked", status: 403 }) };
  return { ok: true, ctx: { ws: u.resellerId, name: u.name, email: u.email }, enabled };
}
