// Technical Support chat, reseller side. A reseller reads and writes only THEIR OWN conversation with the admin team
// (the reseller id comes from the signed-in session, never from the request).
//   GET            -> { thread: { status, messages } }   (also marks the team's replies as read)
//   POST {text}    -> { message }

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { guard } from "@/lib/auth/session";
import { getThread, markRead, postFromReseller } from "@/lib/support/store";

const sent = new Map<string, number[]>();
const tooFast = (id: string, now: number): boolean => {
  if (sent.size > 5000) sent.clear();
  const list = (sent.get(id) ?? []).filter((t) => now - t < 60_000);
  sent.set(id, list);
  if (list.length >= 15) return true;
  list.push(now);
  return false;
};

function who(request: NextRequest) {
  const g = guard(request, ["reseller"]);
  if (!g.ok) return { error: failure({ error: g.error, code: "forbidden", status: g.status }) };
  const u = g.user;
  if (!u?.resellerId) return { error: failure({ error: "This account is not linked to a reseller.", code: "forbidden", status: 403 }) };
  return { me: { resellerId: u.resellerId, name: u.name, email: u.email } };
}

export async function GET(request: NextRequest): Promise<Response> {
  await connection();
  const w = who(request);
  if (w.error) return w.error;
  const t = await getThread(w.me.resellerId);
  if (t && t.resellerUnread > 0) await markRead(w.me.resellerId, "reseller");
  return done({ thread: { status: t?.status ?? "open", messages: t?.messages ?? [] } }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest): Promise<Response> {
  await connection();
  const w = who(request);
  if (w.error) return w.error;
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const now = Date.now();
  if (tooFast(w.me.resellerId, now)) return failure({ error: "You're sending messages too fast. Wait a moment.", code: "rate", status: 429, retryInMs: 30_000 });
  const out = await postFromReseller(w.me, r.body.text, now);
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.code === "full" ? 503 : 400 });
  return done({ message: out.message });
}
