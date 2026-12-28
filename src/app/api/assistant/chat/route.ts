// Cluvex AI Assistant: POST {message, language, threadId?} sends one message and returns the reply and any cards (confirm card, leads, audit...).
// The workspace comes from the session (ownerRoute), never from the request. Actions that cost credits do not run here: see actions/[id].

import { connection, NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson } from "@/lib/auth/http";
import { isLanguage } from "@/lib/assistant/limits";
import { realDeps } from "@/lib/assistant/deps";
import { chat } from "@/lib/assistant/run";
import { getAccount } from "@/lib/admin/workspaces";
import { whoOf } from "@/lib/assistant/who";
import { currentWorkspace } from "@/lib/workspace-context";
import { ownerRoute } from "@/lib/workspace-guard";

const MAX_PER_MINUTE = 12;
const recent = new Map<string, number[]>();
function tooFast(key: string, now = Date.now()): boolean {
  const list = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= MAX_PER_MINUTE) return true;
  list.push(now);
  recent.set(key, list);
  if (recent.size > 500) for (const k of recent.keys()) { if (!(recent.get(k) ?? []).some((t) => now - t < 60_000)) recent.delete(k); }
  return false;
}

export const POST = ownerRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const who = whoOf(request);
  if (!who.ok) return failure({ error: who.error, code: "forbidden", status: who.status });
  const body = (r.body ?? {}) as { message?: unknown; language?: unknown; threadId?: unknown };
  if (typeof body.message !== "string") return failure({ error: "Type a message first.", code: "invalid", status: 400 });
  const ws = currentWorkspace();
  if (tooFast(`${ws ?? "agency"}:${who.user}`)) return failure({ error: "Too many messages. Wait a minute and try again.", code: "throttled", status: 429 });

  const out = await chat(
    { ws, user: who.user, message: body.message, language: isLanguage(body.language) ? body.language : "en", threadId: typeof body.threadId === "string" ? body.threadId : null, plan: (ws ? getAccount(ws)?.preset : null) ?? "active" },
    { tools: realDeps(ws, who.name) },
  );
  if (!out.ok) {
    // A finished quota answers 429 with the limit, what was used and when it resets, so the page can say so.
    if (out.limit !== undefined) {
      const res = NextResponse.json({ ok: false, error: out.error, code: out.code, limit: out.limit, used: out.used, resetsAt: out.resetsAt }, { status: out.status });
      if (out.resetsAt) res.headers.set("Retry-After", String(Math.max(1, Math.ceil((out.resetsAt - Date.now()) / 1000))));
      res.headers.set("Cache-Control", "no-store");
      return res;
    }
    return failure({ error: out.error, code: out.code, status: out.status });
  }
  return done({ threadId: out.threadId, reply: out.reply, cards: out.cards, left: out.left, limit: out.limit });
}, ["admin", "reseller"]);
