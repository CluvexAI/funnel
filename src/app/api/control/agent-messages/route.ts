// The communication gateway for the admin console: talk to any AI agent or AI employee (admin accounts only).
//   GET  ?agent=<slug>  -> { thread: [...], notifications: [the agent's recent notifications to reply to] }
//   GET                 -> { threads: [{ agent, name, last, at, count }] }
//   POST {agent, text, about?}  -> sends the message through the gateway; { sent, reply, thread }
//   POST {action: "clear", agent} -> clears this admin's thread with that agent

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { getAgent, listAgents } from "@/lib/agents/store";
import { clearThread, getThread, threadsOf } from "@/lib/agents/gateway/store";
import { sendToAgent } from "@/lib/agents/gateway/gateway";
import { inboxOf } from "@/lib/agents/notify/store";

export const GET = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const slug = new URL(request.url).searchParams.get("agent");
  if (slug) {
    if (!getAgent(slug)) return failure({ error: "No such agent.", code: "missing", status: 404 });
    return done({ thread: getThread(slug, actor.id).messages, notifications: inboxOf(slug, 10).map((n) => ({ id: n.id, title: n.title, priority: n.priority, at: n.at })) });
  }
  const names = new Map(listAgents().map((a) => [a.slug, a.name]));
  return done({ threads: threadsOf(actor.id).map((t) => ({ ...t, name: names.get(t.agent) ?? t.agent })) });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const slug = str(r.body.agent);
  if (str(r.body.action) === "clear") {
    if (!getAgent(slug)) return failure({ error: "No such agent.", code: "missing", status: 404 });
    clearThread(slug, actor.id);
    return done({ thread: [] });
  }
  const out = await sendToAgent({ agent: slug, adminId: actor.id, adminEmail: actor.email, text: r.body.text, about: r.body.about });
  if (!out.ok) return failure({ error: out.error, code: out.status === 429 ? "rate_limited" : out.status === 404 ? "missing" : "invalid", status: out.status });
  return done({ sent: out.sent, reply: out.reply, thread: getThread(slug, actor.id).messages });
});
