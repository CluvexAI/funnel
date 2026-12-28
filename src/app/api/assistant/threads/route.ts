// Cluvex AI Assistant: GET lists the signed-in person's saved chats and today's message count; DELETE clears all their chats.

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { assistantOn, resolveLimits } from "@/lib/assistant/admin-store";
import { getAccount } from "@/lib/admin/workspaces";
import { assistantEnabled } from "@/lib/assistant/limits";
import { clearUser, listThreads, monthStats, usedToday } from "@/lib/assistant/store";
import { whoOf } from "@/lib/assistant/who";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

export const GET = ownerRoute(async (request: NextRequest) => {
  await connection();
  const who = whoOf(request);
  if (!who.ok) return failure({ error: who.error, code: "forbidden", status: who.status });
  const ws = currentWorkspace();
  const lim = resolveLimits(ws, (ws ? getAccount(ws)?.preset : null) ?? "active");
  const limit = lim.daily;
  return done({ enabled: assistantEnabled() && assistantOn() && lim.enabled && !lim.paused, threads: listThreads(who.user), limit, left: Math.max(0, limit - usedToday(who.user)), stats: monthStats(who.user) });
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (request: NextRequest) => {
  await connection();
  const who = whoOf(request);
  if (!who.ok) return failure({ error: who.error, code: "forbidden", status: who.status });
  return done({ deleted: clearUser(who.user) });
}, ["admin", "reseller"]);
