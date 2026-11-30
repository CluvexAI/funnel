// Admin side of notifications (admin accounts only).
//   GET  -> { sent: [...with read counts], resellers: [{ resellerId, name, email }] }
//   POST {action: "send", title, body, level, audience: "all" | [reseller ids], link} | {action: "delete", id}

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { listAccounts, type Actor } from "@/lib/admin/workspaces";
import { listSent, removeNotification, sendNotification } from "@/lib/notifications/store";

export const GET = adminRoute(async () => {
  await connection();
  return done({ sent: listSent(), resellers: listAccounts().map((a) => ({ resellerId: a.resellerId, name: a.name, email: a.email })) });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  if (action === "send") {
    // Anything but "all" or a list of reseller ids is refused, so a malformed request can never go to everyone.
    if (r.body.audience !== "all" && !Array.isArray(r.body.audience)) return failure({ error: "Choose who to send it to.", code: "invalid", status: 400 });
    const out = sendNotification({ title: r.body.title, body: r.body.body, level: r.body.level, audience: r.body.audience, link: r.body.link }, actor.email);
    if (!out.ok) return failure({ error: out.error, code: "invalid", status: 400 });
    return done({ item: out.item });
  }
  if (action === "delete") {
    if (!removeNotification(str(r.body.id))) return failure({ error: "That notification no longer exists.", code: "missing", status: 404 });
    return done({});
  }
  return failure({ error: "Unknown action.", code: "action", status: 400 });
});
