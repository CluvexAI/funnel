import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";
import { adminDomainAction, listAllDomains, setCap, type AdminAction } from "@/lib/link-in-bio/domain";
import { ownerNames } from "@/lib/admin/oversight";

const ACTIONS: AdminAction[] = ["suspend", "resume", "remove", "recheck", "ssl-active"];

export const GET = adminRoute(async () => {
  await connection();
  const names = ownerNames();
  return done({ domains: listAllDomains().map((d) => ({ ...d, owner: names.get(d.ws) ?? (d.ws || "Company") })) });
});

export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  const ws = str(r.body.ws);
  if (action === "cap") {
    const n = Number(r.body.cap);
    if (!ws || !Number.isFinite(n) || n < 0 || n > 100) return failure({ error: "Enter a limit from 0 to 100.", code: "invalid", status: 400 });
    setCap(ws, n, actor);
    return done({});
  }
  if (!(ACTIONS as string[]).includes(action)) return failure({ error: "Unknown action.", code: "action", status: 400 });
  const out = await adminDomainAction(ws, str(r.body.pageId), action as AdminAction, actor, str(r.body.reason));
  return out.ok ? done({}) : failure({ error: out.error, code: "refused", status: out.status });
});
