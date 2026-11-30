// Technical Support inbox, admin side (admin accounts only).
//   GET              -> { threads: summaries, waiting }
//   GET ?id=<reseller id> -> { thread }  (opening it marks the reseller's messages as read)
//   POST {action: "reply", resellerId, text} | {action: "status", resellerId, status: "open" | "resolved"}

import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import { getThread, listThreads, markRead, postFromAdmin, setStatus, unreadForAdmin } from "@/lib/support/store";

export const GET = adminRoute(async (request: NextRequest) => {
  await connection();
  const id = request.nextUrl.searchParams.get("id");
  if (id) {
    const t = await getThread(id);
    if (!t) return failure({ error: "That conversation doesn't exist.", code: "missing", status: 404 });
    if (t.adminUnread > 0) await markRead(id, "admin");
    return done({ thread: { ...t, adminUnread: 0 } });
  }
  const [threads, waiting] = await Promise.all([listThreads(), unreadForAdmin()]);
  return done({ threads, waiting });
});

export const POST = adminRoute(async (request: NextRequest) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const resellerId = str(r.body.resellerId);
  const action = str(r.body.action);
  if (action === "reply") {
    const out = await postFromAdmin(resellerId, "Cluvex Technical Team", r.body.text);
    if (!out.ok) return failure({ error: out.error, code: out.code, status: out.code === "missing" ? 404 : 400 });
    return done({ message: out.message });
  }
  if (action === "status") {
    const status = str(r.body.status);
    if (status !== "open" && status !== "resolved") return failure({ error: "Unknown status.", code: "invalid", status: 400 });
    if (!(await setStatus(resellerId, status))) return failure({ error: "That conversation doesn't exist.", code: "missing", status: 404 });
    return done({});
  }
  return failure({ error: "Unknown action.", code: "action", status: 400 });
});
