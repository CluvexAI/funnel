import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { currentWorkspace } from "@/lib/workspace-context";
import { checkTotalCount, quotaMessage } from "@/lib/workspace-quota";
import { countSites, duplicateSite, summaryOf } from "@/lib/websites/store";

export const POST = ownerRoute(async (_request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  await connection();
  const q = checkTotalCount(currentWorkspace(), "website-builder", countSites());
  if (!q.ok) return failure({ error: quotaMessage(q), code: "quota", status: 429 });
  const s = duplicateSite((await params).id);
  return s ? done({ site: summaryOf(s) }, { status: 201 }) : failure({ error: "Website not found.", code: "not_found", status: 404 });
}, ["admin", "reseller"]);
