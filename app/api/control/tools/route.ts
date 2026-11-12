import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure, readJson, str } from "@/lib/auth/http";
import { bioAction, listAllTools, listBioPages } from "@/lib/admin/oversight";
import { adminRoute } from "@/lib/admin/route";
import type { Actor } from "@/lib/admin/workspaces";

// GET: records per owner for the remaining tools. GET ?bio=<ws> (or "company"): that owner's link-in-bio pages.
export const GET = adminRoute(async (request: NextRequest) => {
  await connection();
  const bio = request.nextUrl.searchParams.get("bio");
  if (bio !== null) return done({ pages: listBioPages(bio === "company" || bio === "" ? null : bio) });
  return done({ owners: listAllTools() });
});

// {ws ("" = Company), id, action: "unpublish" | "remove", reason}
export const POST = adminRoute(async (request: NextRequest, actor: Actor) => {
  await connection();
  const r = await readJson(request);
  if ("blocked" in r) return r.blocked;
  const action = str(r.body.action);
  if (action !== "unpublish" && action !== "remove") return failure({ error: "Unknown action.", code: "action", status: 400 });
  const out = bioAction(str(r.body.ws) || null, str(r.body.id), action, actor, str(r.body.reason));
  return out.ok ? done({}) : failure({ error: out.error, code: "refused", status: out.status });
});
