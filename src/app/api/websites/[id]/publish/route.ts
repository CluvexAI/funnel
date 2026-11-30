import { connection } from "next/server";
import type { NextRequest } from "next/server";
import { done, failure } from "@/lib/auth/http";
import { ownerRoute } from "@/lib/workspace-guard";
import { publishSite, summaryOf, unpublishSite } from "@/lib/websites/store";

type Ctx = { params: Promise<{ id: string }> };
const missing = () => failure({ error: "Website not found.", code: "not_found", status: 404 });

export const POST = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const s = publishSite((await params).id);
  return s ? done({ site: summaryOf(s) }) : missing();
}, ["admin", "reseller"]);

export const DELETE = ownerRoute(async (_request: NextRequest, { params }: Ctx) => {
  await connection();
  const s = unpublishSite((await params).id);
  return s ? done({ site: summaryOf(s) }) : missing();
}, ["admin", "reseller"]);
