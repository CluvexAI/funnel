// POST /api/inbox/reply { leadId, subject, body }: emails a lead of this workspace. The address is read from the lead, never from the request.
// Replies go to the signed-in account's own email; a white-label client's mail shows its business name as the sender.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { sessionFromRequest } from "@/lib/auth/session";
import { sendReply } from "@/lib/inbox/service";
import { loadWl } from "@/lib/white-label/store";
import { ownerRoute } from "@/lib/workspace-guard";

const perUser = new Map<string, number[]>();
const over = (id: string, now: number): boolean => {
  if (perUser.size > 2000) perUser.clear();
  const hits = (perUser.get(id) ?? []).filter((t) => now - t < 60_000);
  perUser.set(id, hits);
  if (hits.length >= 10) return true; // 10 emails a minute is plenty for a person typing replies
  hits.push(now);
  return false;
};

async function POST_(request: NextRequest): Promise<Response> {
  await connection();
  const user = sessionFromRequest(request)?.user;
  if (!user) return failure({ error: "Sign in first.", code: "unauthorized", status: 401 });
  const now = Date.now();
  if (over(user.id, now)) return failure({ error: "Slow down: too many emails in a minute.", code: "rate_limited", status: 429, retryInMs: 30_000 });
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  // A client's mail is from its business; everyone else's from their own name.
  const business = user.clientOf ? loadWl().clients.find((c) => c.userId === user.id && c.state !== "deleted")?.businessName : "";
  const out = await sendReply(r.body, { name: user.name || user.email, email: user.email, fromName: business || user.name || "" }, now);
  return out.ok ? done({ message: out.message }) : failure(out);
}

export const POST = ownerRoute(POST_);
