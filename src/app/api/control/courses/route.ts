import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { listAllCourses, setAcademyStatus } from "@/lib/admin/oversight";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";

export const GET = adminRoute(async () => {
  await connection();
  return done({ academies: listAllCourses() });
});

// {id, ws ("" = Company), action: "unpublish" | "publish", reason}
export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  if (action !== "unpublish" && action !== "publish") return failure({ error: "Unknown action.", code: "action", status: 400 });
  const out = setAcademyStatus(str(r.body.ws) || null, str(r.body.id), action === "unpublish" ? "draft" : "live", actor, str(r.body.reason));
  return out.ok ? done({}) : failure({ error: out.error, code: "refused", status: out.status });
});
