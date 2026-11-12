// A reseller's notifications from the admin team (they only ever see their own; the reseller id comes from the session).
//   GET             -> { items, unread }
//   GET ?count=1    -> { unread }          (the bell polls this)
//   POST {action: "read", ids: [...]} | {action: "read", all: true}

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { listForReseller, markRead, unreadCount } from "@/lib/notifications/store";

function who(request: NextRequest) {
  const g = guard(request, ["reseller"]);
  if (!g.ok) return { error: failure({ error: g.error, code: "forbidden", status: g.status }) };
  if (!g.user?.resellerId) return { error: failure({ error: "This account is not linked to a reseller.", code: "forbidden", status: 403 }) };
  return { id: g.user.resellerId };
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const w = who(request);
  if (w.error) return w.error;
  const headers = { "Cache-Control": "no-store" };
  if (request.nextUrl.searchParams.get("count")) return done({ unread: unreadCount(w.id) }, { headers });
  const items = listForReseller(w.id);
  return done({ items, unread: items.filter((n) => !n.read).length }, { headers });
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const w = who(request);
  if (w.error) return w.error;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  if (str(r.body.action) !== "read") return failure({ error: "Unknown action.", code: "action", status: 400 });
  const ids = r.body.all === true ? "all" : Array.isArray(r.body.ids) ? r.body.ids.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
  markRead(w.id, ids);
  return done({ unread: unreadCount(w.id) });
}
