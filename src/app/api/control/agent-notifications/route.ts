// What the agents told the admins, shown to the signed-in admin after the agent's and the admin's own settings are applied (admin accounts only).
//   GET  -> { items, unread, prefs, agents: [{ slug, name, minPriority, enabled }] }
//   POST {action: "read", ids: [...] | "all"} | {action: "save-prefs", minPriority?, quiet?, muted?}

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { listAgents } from "@/lib/agents/store";
import { rank } from "@/lib/agents/notify/types";
import { deliveredTo, getAgentNotify, getPrefs, markRead, savePrefs, unreadFor } from "@/lib/agents/notify/store";

const view = (adminId: string) => ({
  items: deliveredTo(adminId),
  unread: unreadFor(adminId),
  prefs: getPrefs(adminId),
  agents: listAgents().map((a) => ({ slug: a.slug, name: a.name, ...getAgentNotify(a.slug) })),
});

export const GET = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  // ?popups=1: the small answer the open console asks for every half minute: unread ones at or above the admin's pop-up priority, newest first.
  if (new URL(request.url).searchParams.get("popups") === "1") {
    const prefs = getPrefs(actor.id);
    const min = prefs.popup === "off" ? null : rank(prefs.popup);
    const items = min === null ? [] : deliveredTo(actor.id, Date.now(), 50).filter((n) => !n.read && rank(n.priority) >= min).slice(0, 5);
    return done({ items: items.map((n) => ({ id: n.id, agent: n.agent, priority: n.priority, title: n.title, body: n.body, link: n.link, at: n.at })) });
  }
  return done(view(actor.id));
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  if (action === "read") {
    const ids = r.body.ids === "all" ? "all" : Array.isArray(r.body.ids) ? r.body.ids.filter((x): x is string => typeof x === "string").slice(0, 500) : null;
    if (!ids) return failure({ error: "Say which notifications to mark as read.", code: "invalid", status: 400 });
    markRead(actor.id, ids);
    return done(view(actor.id));
  }
  if (action === "save-prefs") {
    const out = savePrefs(actor.id, { minPriority: r.body.minPriority, quiet: r.body.quiet, muted: r.body.muted, popup: r.body.popup }, listAgents().map((a) => a.slug));
    if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
    return done(view(actor.id));
  }
  return failure({ error: "Unknown action.", code: "invalid", status: 400 });
});
