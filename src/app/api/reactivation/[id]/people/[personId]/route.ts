// One conversation. GET reads it. POST {action: "takeover"} stops the assistant; {action: "reply", text} sends a typed message.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { conversation, replyByHand, takeOver } from "@/lib/reactivation/people";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string; personId: string }> };

export const GET = ownerRoute(async (_request: NextRequest, ctx: Ctx) => {
  await connection();
  const { id, personId } = await ctx.params;
  const out = conversation(id, personId);
  return out ? done({ ...out }) : failure({ error: "Not found.", code: "missing", status: 404 });
}, ["admin", "reseller"]);

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const { id, personId } = await ctx.params;
  const out = r.body.action === "takeover" ? takeOver(id, personId) : r.body.action === "reply" ? await replyByHand(id, personId, str(r.body.text)) : null;
  if (!out) return failure({ error: "Unknown action.", code: "action", status: 400 });
  return out.ok ? done({}) : failure(out);
}, ["admin", "reseller"]);
