// POST {action: "launch", senderName, consent} | {action: "pause"}. Launching a paused one carries on where it stopped.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { connectReplies } from "@/lib/reactivation/connect";
import { launch, pause } from "@/lib/reactivation/run";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const id = (await ctx.params).id;
  // A launch first makes sure answers can reach us. Without the confirmation nothing outside is touched.
  if (r.body.action === "launch" && r.body.consent === true) {
    const problem = await connectReplies(id);
    if (problem) return failure({ error: problem, code: "replies", status: 409 });
  }
  const out = r.body.action === "launch" ? launch(id, r.body) : r.body.action === "pause" ? pause(id) : null;
  if (!out) return failure({ error: "Unknown action.", code: "action", status: 400 });
  return out.ok ? done({ item: out.item }) : failure(out);
}, ["admin", "reseller"]);
