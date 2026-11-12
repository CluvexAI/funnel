import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { listAllWebinars, setWebinarStatus } from "@/lib/admin/oversight";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";

export const GET = adminRoute(async () => {
  await connection();
  return done({ webinars: listAllWebinars() });
});

// {id, ws ("" = Company), action: "pause" | "resume", reason}
export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  if (action !== "pause" && action !== "resume") return failure({ error: "Unknown action.", code: "action", status: 400 });
  const out = setWebinarStatus(str(r.body.ws) || null, str(r.body.id), action === "pause" ? "draft" : "live", actor, str(r.body.reason));
  return out.ok ? done({}) : failure({ error: out.error, code: "refused", status: out.status });
});
