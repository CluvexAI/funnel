// Cluvex AI Assistant: POST {decision: "confirm" | "cancel"} is the reseller's tap on a confirm card. The stored arguments run once,
// charged through the credit meter; a second tap, an expired card or someone else's card is refused (see lib/assistant/run.ts).

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { realDeps } from "@/lib/assistant/deps";
import { decide } from "@/lib/assistant/run";
import { whoOf } from "@/lib/assistant/who";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

export const POST = ownerRoute(async (request: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const who = whoOf(request);
  if (!who.ok) return failure({ error: who.error, code: "forbidden", status: who.status });
  const decision = (r.body as { decision?: unknown })?.decision;
  if (decision !== "confirm" && decision !== "cancel") return failure({ error: "Choose confirm or cancel.", code: "invalid", status: 400 });
  const out = await decide({ user: who.user, actionId: (await ctx.params).id, decision }, { tools: realDeps(currentWorkspace(), who.name) });
  if (!out.ok) return failure({ error: out.error, code: out.code, status: out.status });
  return done({ status: out.status, text: out.text, cards: out.cards });
}, ["admin", "reseller"]);
