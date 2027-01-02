// POST {step, to, senderName}: sends one saved message to an address the owner types, with sample values filled in.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { testSend } from "@/lib/reactivation/test-send";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

type Ctx = { params: Promise<{ id: string }> };
const recent = new Map<string, number[]>();

export const POST = ownerRoute(async (request: NextRequest, ctx: Ctx) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const who = currentWorkspace() ?? "agency";
  const now = Date.now();
  const times = (recent.get(who) ?? []).filter((t) => now - t < 60_000);
  if (times.length >= 5) return failure({ error: "Too many tests at once. Wait a minute.", code: "throttled", status: 429 });
  recent.set(who, [...times, now]);
  const out = await testSend((await ctx.params).id, Number(r.body.step), str(r.body.to), str(r.body.senderName), now);
  return out.ok ? done({}) : failure(out);
}, ["admin", "reseller"]);
